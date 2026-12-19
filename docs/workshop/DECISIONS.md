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
