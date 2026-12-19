# Taller Wolf · Auditoría de UX a prueba de errores

19 de diciembre de 2026 · U1 · base e259d73. Revisión estática de las rutas del portal para administración y operación. Se contrastaron la especificación, FASE0, DECISIONS, PROGRESS, TASKS, APPOINTMENTS y GUION_PRUEBA_TEST con el código. «Confirmado» describe una ruta posible en el código, no un incidente observado. Sin PostgreSQL, datos reales ni ejecución de transacciones. **NO PROBADO (local)** todo lo visual, las capturas y la interacción en 390 px y escritorio.

|Prioridad|Cantidad|Criterio|
|---|---:|---|
|P0|8|Bloqueo, pérdida o duplicación de datos o movimientos|
|P1|12|Error probable o confusión seria|
|P2|3|Claridad y navegación|

Las referencias son de la base. A = src/actions/workshop.ts, P = src/app/(portal)/portal/workshop/page.tsx, N = src/app/(portal)/portal/workshop/quotes/new/page.tsx. Los nombres de componente sin ruta corresponden a src/components/workshop/ y llevan extensión .tsx. Las pruebas son propuestas para U2. Cada fila contrasta interfaz y persistencia cuando hay escritura.

## P0 confirmados por código

|ID y pantalla|Archivo y línea|Cómo provocarlo y resultado actual|Resultado esperado y corrección concreta|Prueba de aceptación|
|---|---|---|---|---|
|01 · Solicitud y PDF|PrepareWorkshopRequest:27-28, CreateVehicleForm:55-62, N:26, A:174-180,235,325-326,833,851|Dejar placas o km vacíos también en la solicitud original. Se puede guardar borrador pero emitir exige ambos. Se promete completarlos después. El vehículo ya vinculado omite la preparación y el borrador ligado exige el mismo vehículo. Las actualizaciones de vehículo encontradas son próximo servicio y entrega.|Permitir completar en el mismo borrador. Abrir edición de datos faltantes con validación de titular, placas únicas y versión. Volver a emitir sin duplicar.|Probar cada ausencia y ambas, completar y emitir con el mismo vehículo y solicitud.|
|02 · Compras pagadas|CreatePurchaseForm:23-34, A:473-504, prisma/schema.prisma:1815-1834|Guardar compra pagada, perder la respuesta tras confirmar la transacción y reenviar. Cada envío genera otra clave. Incluso con el mismo folio puede crear otra compra, entrada y salida de caja.|Una operación por intento lógico. Conservar clave al reintentar, verificar contenido y recuperar el resultado al volver a abrir.|Simular respuesta perdida y repetir. Contar una compra, una entrada por línea y un egreso.|
|03 · Cobro parcial|OrderOperations:86, QuoteActions:230-277, A:700-713,761-779|Con saldo de 1000 registrar 200, perder respuesta, recargar y repetir el mismo recibo. La clave en memoria cambia y el saldo aún permite otros 200. Es un ingreso contable duplicado, sin evidencia de cargo bancario.|Recuperar recibo pendiente por clave estable al recargar, mostrar último movimiento y distinguir expresamente otro abono.|Perder respuesta, reabrir y recuperar saldo 800. Otro abono deliberado sí deja 600.|
|04 · Cotizar desde solicitud|CreateQuoteForm:125-136, A:238-242,276-278|Abrir la misma solicitud preparada en dos pestañas, guardar precios distintos. La segunda recibe el identificador de la primera y navega como si guardara sus líneas. Se pierde la segunda captura.|Comparar contenido al reutilizar. Si difiere, conservar captura y ofrecer comparar con la existente.|Guardar 100 y 150 concurrentemente. Debe haber un borrador y un conflicto visible con los 150 recuperables.|
|05 · Recepción simultánea|OrderOperations:55-78, A:536-545|Dos personas abren recepción. Una guarda daños y la otra guarda combustible desde la copia anterior. Se reemplaza el checklist completo sin comprobar versión.|Detectar conflicto con versión en el filtro de escritura y permitir reconciliar campos.|Dos sesiones, conservar daños y combustible sin sobrescritura silenciosa.|
|06 · Diagnóstico y trabajo|OrderOperations:68-82, A:542-543,568-587|Guardar diagnóstico A, corregir a B sin guardar e iniciar reparación. El botón externo usa A ya persistido y al avanzar desaparece el formulario de B.|Impedir avanzar con cambios pendientes o guardar y avanzar en una transacción que compruebe versión.|Con foto y existencias, avanzar tras corregir. Debe quedar B o seguir visible para guardar.|
|07 · Compras e inventario|P:191,254, CreatePurchaseForm:38-42, N:19, A:219-221,476-478,583|Crear 201 piezas y buscar comprar la última en orden alfabético. El selector recibe 200 sin búsqueda remota. Tampoco se ofrece en nueva cotización y sin existencia se bloquea el trabajo que la necesite.|Buscar por código o nombre en todo el catálogo paginado y conservar la selección.|Con 201 piezas comprar y cotizar la última, comprobar su identificador y existencia.|
|08 · Cotización manual|CreateQuoteForm:125-136, A:230-242,276-278|Guardar sin solicitud ni edición. Si se pierde la respuesta y se reenvía, la creación directa carece de clave y del bloqueo por solicitud. Quedan dos borradores.|Mantener clave de creación por borrador y resolver reintentos en servidor con unicidad por organización.|Repetir tras corte con la misma clave y obtener el mismo identificador. Una nueva cotización deliberada debe ser independiente.|

## P1 confirmados por código

|ID y pantalla|Archivo y línea|Cómo provocarlo y resultado actual|Resultado esperado y corrección concreta|Prueba de aceptación|
|---|---|---|---|---|
|09 · Solicitudes|WorkshopRequests:30-32, A:118-124|Descartar desde una pestaña vieja tras cotizar en otra. Cero filas modificadas y aviso de éxito.|Devolver estado explícito y enlace a la cotización si ya existe.|Concurrencia con cotización, sin éxito falso.|
|10 · Preparar vehículo|PrepareWorkshopRequest:18,28, A:141-147,177-180|Escribir 12.5 km. El patrón acepta punto y se eliminan separadores, queda 125.|Aceptar solo enteros o agrupaciones de miles válidas y mostrar cifra interpretada.|Rechazar 12.5 y 1,,2. Verificar 12000.|
|11 · Vehículo existente|PrepareWorkshopRequest:18-20, A:170-175|Ingresar placas de un auto y VIN de otro del mismo cliente. La primera coincidencia por cualquiera basta, sin conciliar los dos. Tampoco se aplican km nuevos al reutilizar.|Bloquear discrepancias, mostrar ficha y pedir confirmación de datos a actualizar.|Dos autos del titular, identificadores cruzados, ninguna vinculación.|
|12 · Emitir PDF|QuoteActions:86-101, A:233,316-343|Tocar Emitir folio para revisar. La emisión ya impide editar directamente aunque siga en borrador.|Advertir que se fijan los precios y ofrecer vista previa antes de confirmar.|Cancelar sin folio y editar. Confirmar una vez y comprobar bloqueo.|
|13 · Aprobar y convertir|QuoteActions:44,136-174, A:352-362,377-382|Tocar Registrar aprobación con WhatsApp preseleccionado. Se admite también llamada y se habilita conversión sin acreditar autorización escrita prevista en la especificación.|Exigir elección expresa y referencia a la autorización según acuerdo del taller. Validar en servidor.|No aprobar por omisión. Comprobar referencia al convertir y rechazo por vencimiento.|
|14 · Recepción|OrderOperations:73-81, A:529-543,570-571|No abrir checklist, guardar campos vacíos y subir foto. Se guarda un objeto que satisface la comprobación de presencia.|Distinguir sin revisar de sin daños mediante declaración explícita por apartado.|Campos intactos impiden avanzar, respuestas negativas explícitas permiten continuar.|
|15 · Cobro directo y crédito|OrderOperations:86-88, A:700-713,784-789|Pulsar pago con método equivocado o autorizar crédito por error. Se registra directamente y otra autorización puede sustituir la nota.|Mostrar folio, método, importe, saldo posterior o condiciones y pedir confirmación. Versionar cambios de crédito.|Cancelar sin movimiento ni autorización, confirmar una vez y revisar saldo.|
|16 · Entrega|OrderOperations:18,87-89, A:839-851|Con foto y saldo resuelto pulsar entregar sin revisar km. Se propone ingreso como salida y se cierra con un toque, incluso con casilla desmarcada.|Solicitar lectura o confirmar que no cambió. Resumir piezas y crédito antes de cerrar.|Volver sin cierre, confirmar km iguales expresamente, rechazar menores y saldo sin crédito.|
|17 · Panel|WorkshopCollection:38-68, A:735-749|Tocar descartar en vez de confirmar. El aviso queda revisado sin ingreso y no admite invertir la decisión por esa vía.|Confirmar con importe, orden y efecto. Ofrecer enlace para corregir discrepancias.|Volver deja aviso pendiente. Dos confirmaciones crean un solo ingreso.|
|18 · Citas|src/components/appointments/AppointmentDetail.tsx:18,39, src/actions/appointments.ts:220-249|Tocar Cancelar una vez o hacerlo en ficha antigua tras reprogramar. Actualiza por identificador sin cotejar horario visto.|Confirmar fecha, cliente y vehículo. Actualizar solo si horario y estado siguen iguales.|Reprogramar en otra ventana, rechazar cancelación antigua y mostrar nueva fecha.|
|19 · Caja|P:196-201,256-261, A:712|Registrar dos abonos iguales de distintas órdenes. Solo se ven concepto, método e importe. Con 51 ingresos el reporte suma todos y el listado trae 50.|Mostrar fecha, hora y folio, paginar con total filtrado y estado vacío.|Conciliar los 51 y distinguir órdenes sin salir de Caja.|
|20 · Compras|CreatePurchaseForm:37-42, A:482-496|Marcar pagada y guardar varias líneas. El servidor calcula y registra el egreso sin mostrar total previo en el formulario.|Mostrar subtotal, IVA, total y método antes de confirmar, calculados con la misma regla.|Comparar vista previa y egreso con decimales, cancelar sin guardar.|

## P2

|ID y pantalla|Archivo y línea|Cómo provocarlo y resultado actual|Resultado esperado y corrección concreta|Prueba de aceptación|
|---|---|---|---|---|
|21 · Inventario|CreatePartForm:30-35, A:449|Dar de alta pieza sin conocer SKU. Se exige la sigla y se repite al duplicar.|Rotular Código de refacción (SKU), dar ejemplo y enlazar pieza existente.|Probar código repetido y abrir la ficha correcta.|
|22 · Contactos|P:94-96, WorkshopContactsTable:14-17|Con 51 clientes se rotula la longitud de la muestra como clientes. Tabla de mínimo 720 px con desplazamiento interno.|Indicar cuántos se muestran del total, paginar y ofrecer tarjetas en móvil.|Llegar al 51 y a las acciones a 390 px sin desplazar toda la página.|
|23 · Volver de cotización|N:23, CreateQuoteForm:446-455, A:208|Editar desde Mis cotizaciones y volver. El enlace fijo abre pendientes. Quitar línea modifica solo memoria y no hay deshacer antes de guardar.|Conservar origen y filtros, advertir cambios pendientes y ofrecer deshacer.|Quitar y restaurar línea, volver a la página de origen con sus filtros.|

## Cobertura y protecciones observadas

|Pantalla revisada en código|Qué se conserva o qué falta verificar|
|---|---|
|Solicitudes, detalle y Cotizar|WorkshopRequests:25-32 confirma descarte y refresca. A:131-156 comprueba identidad y bloquea la solicitud al vincular. Ver 01,04,09-11.|
|Vehículos, alta y ficha|A:79-92 valida VIN y busca duplicados con identificadores. La ficha y el próximo servicio no resuelven 01.|
|Nueva cotización, edición, emisión, PDF, envío y conversión|A:233-235 comprueba versión al editar. QuoteActions:103-133 abre PDF y WhatsApp por separado de marcar enviada. src/app/api/workshop/quotes/[id]/pdf/route.ts:13-32 comprueba acceso y folio. Respuestas 401, 403 o 404 vacías, comprobar experiencia al caducar sesión. A:378-420 bloquea la fila y exige aprobación vigente, por lo que repetir conversión no crea dos órdenes.|
|Recepción y fotos de las tres fases|OrderOperations:39-52 distingue cuota, tamaño y frecuencia, refresca al guardar. src/app/api/workshop/orders/[id]/photos/route.ts:81-100 protege cuota, no identifica reenvíos del mismo archivo. Por confirmar si conviene deduplicar imágenes iguales en una fase.|
|Trabajo y adicionales|A:574-592 exige diagnóstico, existencias y foto para terminar. AddAuthorizedLine:24-27 conserva clave para reintento y A:620-654 coteja contenido y descuenta material según fase.|
|Cobro desde cotización, orden y aviso de mecánico|QuoteActions:187-255 ofrece confirmación y cancelar. A:696-730 bloquea orden, controla saldo y avisos pendientes. WorkshopCollection:91-122 mantiene clave durante el montaje. Ver 03,15,17.|
|Devoluciones, cancelaciones y entrega|WorkshopCorrections:287-375 pide conformidad. A:938-969 verifica versión, pagos, piezas y clave al cancelar. A:845-851 impide entrega sin foto o con deuda sin crédito.|
|Caja, Compras e Inventario|P:187-201,254-261 separa reporte y movimientos. A:433-504 controla código repetido y piezas de la organización. Ver 02,07,19-21.|
|Contactos|P:94-96 separa clientes y prospectos sin cliente vinculado. La fusión posterior del CRM queda fuera del recorrido.|
|Citas, agenda, ficha y reprogramación|src/components/appointments/Agenda.tsx:17-27 filtra por estado. src/actions/appointments.ts:37-94,180-249 revisa solapamiento al reservar o reactivar. Revisada la entrada pública en src/app/api/workshop/public/appointments/route.ts:17-25, sin probar la web externa.|
|Panel|WorkshopPanel:92-110,252-264,351-368 enlaza pendientes, cobros y revisión de cancelación. WorkshopCollection:20,38-48 refresca al revisar. A:753-756 limita el aplazamiento. Ver 17.|

No se omitió ninguna pantalla solicitada del portal en la lectura estática. No se evaluaron integraciones externas, configuración general ni impresión física. No se da por probada la persistencia tras recarga de formularios sin enviar. Probar también navegación hacia atrás, dos pestañas, red lenta, doble toque, errores en español y reapertura con sesión vencida.

## Capturas faltantes · NO PROBADO (local)

Repetir cada serie a 390 px y en escritorio, con datos ficticios y roles de administración y mecánico según acceso. Capturar antes y después de guardar, error y recuperación. En móvil incluir teclado abierto, último botón, desplazamiento de tablas y ampliación de texto. Por confirmar si algún botón queda tapado.

- Panel con aviso y sin pendientes, solicitudes, descarte, identidad y vehículo incompleto.
- Cotización con varias líneas, edición, emisión fallida, PDF abierto, envío, aprobación y orden creada.
- Recepción con checklist abierto, fotos de cada fase, error de tamaño, diagnóstico, falta de existencias y adicional.
- Anticipo, aviso y revisión, crédito, devolución, cancelación, entrega bloqueada y completada.
- Caja con reporte extenso y sin resultados, compra pagada con varias piezas, inventario y código duplicado.
- Contactos con nombres largos, agenda, ficha, reprogramación y cancelación.

## Reparto U2 sin archivos compartidos

Cada grupo es propietario exclusivo de los archivos indicados y de sus pruebas nuevas en un directorio propio. Los números pueden repetirse entre interfaz y servidor. Acordar contratos antes de integrar y probar en conjunto.

|Grupo|Archivos exclusivos|IDs|
|---|---|---|
|A · Persistencia|A, prisma/schema.prisma y migraciones nuevas|01-06,08-17,21|
|B · Consultas y navegación|P, N, WorkshopContactsTable, WorkshopPanel|07,19,22,23 y paso de versiones y datos a componentes|
|C · Solicitudes y precios|WorkshopRequests, PrepareWorkshopRequest, CreateVehicleForm, CreateQuoteForm, QuoteActions|01,03,04,07-13,23|
|D · Orden y caja operativa|OrderOperations, WorkshopCollection, WorkshopCorrections|03,05,06,14-17|
|E · Abastecimiento|CreatePurchaseForm, CreatePartForm|02,07,20,21|
|F · Agenda|src/components/appointments/AppointmentDetail.tsx y src/actions/appointments.ts|18|

## Preguntas para Reynol

- ¿Cómo se documenta un vehículo sin placas o con odómetro averiado antes de emitir?
- ¿Qué comprobante escrito debe quedar si el cliente autorizó en persona o por llamada?
- ¿Quién puede corregir un aviso descartado y modificar condiciones de crédito ya registradas?
- ¿Qué debe marcarse cuando no hubo piezas sustituidas y qué revisiones de recepción deben ser obligatorias?
