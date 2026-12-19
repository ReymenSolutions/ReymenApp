# Taller Wolf ? Auditor?a de UX a prueba de errores

19 de diciembre de 2026 ? U1 ? base e259d73. Revisi?n est?tica de las rutas del portal para administraci?n y operaci?n. Se contrastaron la especificaci?n, FASE0, DECISIONS, PROGRESS, TASKS, APPOINTMENTS y GUION_PRUEBA_TEST con el c?digo. ?Confirmado? describe una ruta posible en el c?digo, no un incidente observado. Sin PostgreSQL, datos reales ni ejecuci?n de transacciones. **NO PROBADO (local)** todo lo visual, las capturas y la interacci?n en 390 px y escritorio.

|Prioridad|Cantidad|Criterio|
|---|---:|---|
|P0|8|Bloqueo, p?rdida o duplicaci?n de datos o movimientos|
|P1|12|Error probable o confusi?n seria|
|P2|3|Claridad y navegaci?n|

Las referencias son de la base. A = src/actions/workshop.ts, P = src/app/(portal)/portal/workshop/page.tsx, N = src/app/(portal)/portal/workshop/quotes/new/page.tsx. Los nombres de componente sin ruta corresponden a src/components/workshop/ y llevan extensi?n .tsx. Las pruebas son propuestas para U2. Cada fila contrasta interfaz y persistencia cuando hay escritura.

## P0 confirmados por c?digo

|ID y pantalla|Archivo y l?nea|C?mo provocarlo y resultado actual|Resultado esperado y correcci?n concreta|Prueba de aceptaci?n|
|---|---|---|---|---|
|01 ? Solicitud y PDF|PrepareWorkshopRequest:27-28, CreateVehicleForm:55-62, N:26, A:174-180,235,325-326,833,851|Dejar placas o km vac?os tambi?n en la solicitud original. Se puede guardar borrador pero emitir exige ambos. Se promete completarlos despu?s. El veh?culo ya vinculado omite la preparaci?n y el borrador ligado exige el mismo veh?culo. Las actualizaciones de veh?culo encontradas son pr?ximo servicio y entrega.|Permitir completar en el mismo borrador. Abrir edici?n de datos faltantes con validaci?n de titular, placas ?nicas y versi?n. Volver a emitir sin duplicar.|Probar cada ausencia y ambas, completar y emitir con el mismo veh?culo y solicitud.|
|02 ? Compras pagadas|CreatePurchaseForm:23-34, A:473-504, prisma/schema.prisma:1815-1834|Guardar compra pagada, perder la respuesta tras confirmar la transacci?n y reenviar. Cada env?o genera otra clave. Incluso con el mismo folio puede crear otra compra, entrada y salida de caja.|Una operaci?n por intento l?gico. Conservar clave al reintentar, verificar contenido y recuperar el resultado al volver a abrir.|Simular respuesta perdida y repetir. Contar una compra, una entrada por l?nea y un egreso.|
|03 ? Cobro parcial|OrderOperations:86, QuoteActions:230-277, A:700-713,761-779|Con saldo de 1000 registrar 200, perder respuesta, recargar y repetir el mismo recibo. La clave en memoria cambia y el saldo a?n permite otros 200. Es un ingreso contable duplicado, sin evidencia de cargo bancario.|Recuperar recibo pendiente por clave estable al recargar, mostrar ?ltimo movimiento y distinguir expresamente otro abono.|Perder respuesta, reabrir y recuperar saldo 800. Otro abono deliberado s? deja 600.|
|04 ? Cotizar desde solicitud|CreateQuoteForm:125-136, A:238-242,276-278|Abrir la misma solicitud preparada en dos pesta?as, guardar precios distintos. La segunda recibe el identificador de la primera y navega como si guardara sus l?neas. Se pierde la segunda captura.|Comparar contenido al reutilizar. Si difiere, conservar captura y ofrecer comparar con la existente.|Guardar 100 y 150 concurrentemente. Debe haber un borrador y un conflicto visible con los 150 recuperables.|
|05 ? Recepci?n simult?nea|OrderOperations:55-78, A:536-545|Dos personas abren recepci?n. Una guarda da?os y la otra guarda combustible desde la copia anterior. Se reemplaza el checklist completo sin comprobar versi?n.|Detectar conflicto con versi?n en el filtro de escritura y permitir reconciliar campos.|Dos sesiones, conservar da?os y combustible sin sobrescritura silenciosa.|
|06 ? Diagn?stico y trabajo|OrderOperations:68-82, A:542-543,568-587|Guardar diagn?stico A, corregir a B sin guardar e iniciar reparaci?n. El bot?n externo usa A ya persistido y al avanzar desaparece el formulario de B.|Impedir avanzar con cambios pendientes o guardar y avanzar en una transacci?n que compruebe versi?n.|Con foto y existencias, avanzar tras corregir. Debe quedar B o seguir visible para guardar.|
|07 ? Compras e inventario|P:191,254, CreatePurchaseForm:38-42, N:19, A:219-221,476-478,583|Crear 201 piezas y buscar comprar la ?ltima en orden alfab?tico. El selector recibe 200 sin b?squeda remota. Tampoco se ofrece en nueva cotizaci?n y sin existencia se bloquea el trabajo que la necesite.|Buscar por c?digo o nombre en todo el cat?logo paginado y conservar la selecci?n.|Con 201 piezas comprar y cotizar la ?ltima, comprobar su identificador y existencia.|
|08 ? Cotizaci?n manual|CreateQuoteForm:125-136, A:230-242,276-278|Guardar sin solicitud ni edici?n. Si se pierde la respuesta y se reenv?a, la creaci?n directa carece de clave y del bloqueo por solicitud. Quedan dos borradores.|Mantener clave de creaci?n por borrador y resolver reintentos en servidor con unicidad por organizaci?n.|Repetir tras corte con la misma clave y obtener el mismo identificador. Una nueva cotizaci?n deliberada debe ser independiente.|

## P1 confirmados por c?digo

|ID y pantalla|Archivo y l?nea|C?mo provocarlo y resultado actual|Resultado esperado y correcci?n concreta|Prueba de aceptaci?n|
|---|---|---|---|---|
|09 ? Solicitudes|WorkshopRequests:30-32, A:118-124|Descartar desde una pesta?a vieja tras cotizar en otra. Cero filas modificadas y aviso de ?xito.|Devolver estado expl?cito y enlace a la cotizaci?n si ya existe.|Concurrencia con cotizaci?n, sin ?xito falso.|
|10 ? Preparar veh?culo|PrepareWorkshopRequest:18,28, A:141-147,177-180|Escribir 12.5 km. El patr?n acepta punto y se eliminan separadores, queda 125.|Aceptar solo enteros o agrupaciones de miles v?lidas y mostrar cifra interpretada.|Rechazar 12.5 y 1,,2. Verificar 12000.|
|11 ? Veh?culo existente|PrepareWorkshopRequest:18-20, A:170-175|Ingresar placas de un auto y VIN de otro del mismo cliente. La primera coincidencia por cualquiera basta, sin conciliar los dos. Tampoco se aplican km nuevos al reutilizar.|Bloquear discrepancias, mostrar ficha y pedir confirmaci?n de datos a actualizar.|Dos autos del titular, identificadores cruzados, ninguna vinculaci?n.|
|12 ? Emitir PDF|QuoteActions:86-101, A:233,316-343|Tocar Emitir folio para revisar. La emisi?n ya impide editar directamente aunque siga en borrador.|Advertir que se fijan los precios y ofrecer vista previa antes de confirmar.|Cancelar sin folio y editar. Confirmar una vez y comprobar bloqueo.|
|13 ? Aprobar y convertir|QuoteActions:44,136-174, A:352-362,377-382|Tocar Registrar aprobaci?n con WhatsApp preseleccionado. Se admite tambi?n llamada y se habilita conversi?n sin acreditar autorizaci?n escrita prevista en la especificaci?n.|Exigir elecci?n expresa y referencia a la autorizaci?n seg?n acuerdo del taller. Validar en servidor.|No aprobar por omisi?n. Comprobar referencia al convertir y rechazo por vencimiento.|
|14 ? Recepci?n|OrderOperations:73-81, A:529-543,570-571|No abrir checklist, guardar campos vac?os y subir foto. Se guarda un objeto que satisface la comprobaci?n de presencia.|Distinguir sin revisar de sin da?os mediante declaraci?n expl?cita por apartado.|Campos intactos impiden avanzar, respuestas negativas expl?citas permiten continuar.|
|15 ? Cobro directo y cr?dito|OrderOperations:86-88, A:700-713,784-789|Pulsar pago con m?todo equivocado o autorizar cr?dito por error. Se registra directamente y otra autorizaci?n puede sustituir la nota.|Mostrar folio, m?todo, importe, saldo posterior o condiciones y pedir confirmaci?n. Versionar cambios de cr?dito.|Cancelar sin movimiento ni autorizaci?n, confirmar una vez y revisar saldo.|
|16 ? Entrega|OrderOperations:18,87-89, A:839-851|Con foto y saldo resuelto pulsar entregar sin revisar km. Se propone ingreso como salida y se cierra con un toque, incluso con casilla desmarcada.|Solicitar lectura o confirmar que no cambi?. Resumir piezas y cr?dito antes de cerrar.|Volver sin cierre, confirmar km iguales expresamente, rechazar menores y saldo sin cr?dito.|
|17 ? Panel|WorkshopCollection:38-68, A:735-749|Tocar descartar en vez de confirmar. El aviso queda revisado sin ingreso y no admite invertir la decisi?n por esa v?a.|Confirmar con importe, orden y efecto. Ofrecer enlace para corregir discrepancias.|Volver deja aviso pendiente. Dos confirmaciones crean un solo ingreso.|
|18 ? Citas|src/components/appointments/AppointmentDetail.tsx:18,39, src/actions/appointments.ts:220-249|Tocar Cancelar una vez o hacerlo en ficha antigua tras reprogramar. Actualiza por identificador sin cotejar horario visto.|Confirmar fecha, cliente y veh?culo. Actualizar solo si horario y estado siguen iguales.|Reprogramar en otra ventana, rechazar cancelaci?n antigua y mostrar nueva fecha.|
|19 ? Caja|P:196-201,256-261, A:712|Registrar dos abonos iguales de distintas ?rdenes. Solo se ven concepto, m?todo e importe. Con 51 ingresos el reporte suma todos y el listado trae 50.|Mostrar fecha, hora y folio, paginar con total filtrado y estado vac?o.|Conciliar los 51 y distinguir ?rdenes sin salir de Caja.|
|20 ? Compras|CreatePurchaseForm:37-42, A:482-496|Marcar pagada y guardar varias l?neas. El servidor calcula y registra el egreso sin mostrar total previo en el formulario.|Mostrar subtotal, IVA, total y m?todo antes de confirmar, calculados con la misma regla.|Comparar vista previa y egreso con decimales, cancelar sin guardar.|

## P2

|ID y pantalla|Archivo y l?nea|C?mo provocarlo y resultado actual|Resultado esperado y correcci?n concreta|Prueba de aceptaci?n|
|---|---|---|---|---|
|21 ? Inventario|CreatePartForm:30-35, A:449|Dar de alta pieza sin conocer SKU. Se exige la sigla y se repite al duplicar.|Rotular C?digo de refacci?n (SKU), dar ejemplo y enlazar pieza existente.|Probar c?digo repetido y abrir la ficha correcta.|
|22 ? Contactos|P:94-96, WorkshopContactsTable:14-17|Con 51 clientes se rotula la longitud de la muestra como clientes. Tabla de m?nimo 720 px con desplazamiento interno.|Indicar cu?ntos se muestran del total, paginar y ofrecer tarjetas en m?vil.|Llegar al 51 y a las acciones a 390 px sin desplazar toda la p?gina.|
|23 ? Volver de cotizaci?n|N:23, CreateQuoteForm:446-455, A:208|Editar desde Mis cotizaciones y volver. El enlace fijo abre pendientes. Quitar l?nea modifica solo memoria y no hay deshacer antes de guardar.|Conservar origen y filtros, advertir cambios pendientes y ofrecer deshacer.|Quitar y restaurar l?nea, volver a la p?gina de origen con sus filtros.|

## Cobertura y protecciones observadas

|Pantalla revisada en c?digo|Qu? se conserva o qu? falta verificar|
|---|---|
|Solicitudes, detalle y Cotizar|WorkshopRequests:25-32 confirma descarte y refresca. A:131-156 comprueba identidad y bloquea la solicitud al vincular. Ver 01,04,09-11.|
|Veh?culos, alta y ficha|A:79-92 valida VIN y busca duplicados con identificadores. La ficha y el pr?ximo servicio no resuelven 01.|
|Nueva cotizaci?n, edici?n, emisi?n, PDF, env?o y conversi?n|A:233-235 comprueba versi?n al editar. QuoteActions:103-133 abre PDF y WhatsApp por separado de marcar enviada. src/app/api/workshop/quotes/[id]/pdf/route.ts:13-32 comprueba acceso y folio. Respuestas 401, 403 o 404 vac?as, comprobar experiencia al caducar sesi?n. A:378-420 bloquea la fila y exige aprobaci?n vigente, por lo que repetir conversi?n no crea dos ?rdenes.|
|Recepci?n y fotos de las tres fases|OrderOperations:39-52 distingue cuota, tama?o y frecuencia, refresca al guardar. src/app/api/workshop/orders/[id]/photos/route.ts:81-100 protege cuota, no identifica reenv?os del mismo archivo. Por confirmar si conviene deduplicar im?genes iguales en una fase.|
|Trabajo y adicionales|A:574-592 exige diagn?stico, existencias y foto para terminar. AddAuthorizedLine:24-27 conserva clave para reintento y A:620-654 coteja contenido y descuenta material seg?n fase.|
|Cobro desde cotizaci?n, orden y aviso de mec?nico|QuoteActions:187-255 ofrece confirmaci?n y cancelar. A:696-730 bloquea orden, controla saldo y avisos pendientes. WorkshopCollection:91-122 mantiene clave durante el montaje. Ver 03,15,17.|
|Devoluciones, cancelaciones y entrega|WorkshopCorrections:287-375 pide conformidad. A:938-969 verifica versi?n, pagos, piezas y clave al cancelar. A:845-851 impide entrega sin foto o con deuda sin cr?dito.|
|Caja, Compras e Inventario|P:187-201,254-261 separa reporte y movimientos. A:433-504 controla c?digo repetido y piezas de la organizaci?n. Ver 02,07,19-21.|
|Contactos|P:94-96 separa clientes y prospectos sin cliente vinculado. La fusi?n posterior del CRM queda fuera del recorrido.|
|Citas, agenda, ficha y reprogramaci?n|src/components/appointments/Agenda.tsx:17-27 filtra por estado. src/actions/appointments.ts:37-94,180-249 revisa solapamiento al reservar o reactivar. Revisada la entrada p?blica en src/app/api/workshop/public/appointments/route.ts:17-25, sin probar la web externa.|
|Panel|WorkshopPanel:92-110,252-264,351-368 enlaza pendientes, cobros y revisi?n de cancelaci?n. WorkshopCollection:20,38-48 refresca al revisar. A:753-756 limita el aplazamiento. Ver 17.|

No se omiti? ninguna pantalla solicitada del portal en la lectura est?tica. No se evaluaron integraciones externas, configuraci?n general ni impresi?n f?sica. No se da por probada la persistencia tras recarga de formularios sin enviar. Probar tambi?n navegaci?n hacia atr?s, dos pesta?as, red lenta, doble toque, errores en espa?ol y reapertura con sesi?n vencida.

## Capturas faltantes ? NO PROBADO (local)

Repetir cada serie a 390 px y en escritorio, con datos ficticios y roles de administraci?n y mec?nico seg?n acceso. Capturar antes y despu?s de guardar, error y recuperaci?n. En m?vil incluir teclado abierto, ?ltimo bot?n, desplazamiento de tablas y ampliaci?n de texto. Por confirmar si alg?n bot?n queda tapado.

- Panel con aviso y sin pendientes, solicitudes, descarte, identidad y veh?culo incompleto.
- Cotizaci?n con varias l?neas, edici?n, emisi?n fallida, PDF abierto, env?o, aprobaci?n y orden creada.
- Recepci?n con checklist abierto, fotos de cada fase, error de tama?o, diagn?stico, falta de existencias y adicional.
- Anticipo, aviso y revisi?n, cr?dito, devoluci?n, cancelaci?n, entrega bloqueada y completada.
- Caja con reporte extenso y sin resultados, compra pagada con varias piezas, inventario y c?digo duplicado.
- Contactos con nombres largos, agenda, ficha, reprogramaci?n y cancelaci?n.

## Reparto U2 sin archivos compartidos

Cada grupo es propietario exclusivo de los archivos indicados y de sus pruebas nuevas en un directorio propio. Los n?meros pueden repetirse entre interfaz y servidor. Acordar contratos antes de integrar y probar en conjunto.

|Grupo|Archivos exclusivos|IDs|
|---|---|---|
|A ? Persistencia|A, prisma/schema.prisma y migraciones nuevas|01-06,08-17,21|
|B ? Consultas y navegaci?n|P, N, WorkshopContactsTable, WorkshopPanel|07,19,22,23 y paso de versiones y datos a componentes|
|C ? Solicitudes y precios|WorkshopRequests, PrepareWorkshopRequest, CreateVehicleForm, CreateQuoteForm, QuoteActions|01,03,04,07-13,23|
|D ? Orden y caja operativa|OrderOperations, WorkshopCollection, WorkshopCorrections|03,05,06,14-17|
|E ? Abastecimiento|CreatePurchaseForm, CreatePartForm|02,07,20,21|
|F ? Agenda|src/components/appointments/AppointmentDetail.tsx y src/actions/appointments.ts|18|

## Preguntas para Reynol

- ?C?mo se documenta un veh?culo sin placas o con od?metro averiado antes de emitir?
- ?Qu? comprobante escrito debe quedar si el cliente autoriz? en persona o por llamada?
- ?Qui?n puede corregir un aviso descartado y modificar condiciones de cr?dito ya registradas?
- ?Qu? debe marcarse cuando no hubo piezas sustituidas y qu? revisiones de recepci?n deben ser obligatorias?
