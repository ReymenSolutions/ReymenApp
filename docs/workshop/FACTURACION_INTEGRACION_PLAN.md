# Integración de facturación de Taller Wolf

18 de diciembre de 2026 · PASA (revisión documental). El MVP mantiene la facturación externa. No se integró código ni se ejecutaron migraciones. No se encontraron docs/PROMPT_ORCA_WOLF.md ni docs/ORCA_ARRANQUE_WOLF.md en este corte.

## Comparación reproducible

Tras git fetch origin, A = origin/codex/workshop-wolf-site-crm (648d42a), B = origin/codex/workshop-fiscal-sandbox (5022772). Base común c41290b. git rev-list --left-right --count A...B dio 45 y 5. Exclusivos de cada lado, del más reciente al más antiguo.

- A · 648d42a 3467e90 4115b20 23f205c 3c6e2bd 8af32af f7345f3 bbb894d 3233b47 af19024 c6646ac 167649c e630b6c e0c5e58 c75021c 03f93ca 6ae8b1c add9f8f 933aa63 fa9e37e e5cca2d 580c405 5506a92 4936d64 75e5246 cfa0fac 6eafd39 65c2475 7e7c3c7 cbd5375 4186406 764b15b 24df7b0 5c79df7 436ec4b dadbe4b c4823c1 3634098 1825217 c79f2dc 736c72c 2ee4612 d3f9b06 7f2cb2a a6bcc33.
- B · 5022772 y 6c68774 estabilizan pruebas, 5b613b5 protege borradores y emisor, 30c99eb corrige el piloto y 072f73f introduce el flujo.

git merge-tree --write-tree --name-only A B detectó solo dos conflictos. En prisma/schema.prisma se superponen bloques al final del archivo. Conservar Reventa y los cinco modelos fiscales, revisar relaciones inversas y campos combinados automáticamente. En src/proxy.ts conservar isResaleFeedRoute e isFiscalFileCapability. Esta excepción evita el inicio de sesión para archivos compartidos. Conservar la protección existente en src/app/api/workshop/invoices/[id]/[format]/route.ts. Para enlaces compartidos exige sandbox, WORKSHOP_FISCAL_WOLF_ORG_ID, organización activa con slug taller-wolf y módulo WORKSHOP. En src/lib/workshop/fiscal/share.ts, verifyFiscalFile comprueba HMAC-SHA256 con timingSafeEqual, vigencia máxima de 15 minutos y coincidencia de organización, factura y formato. El token viaja en la consulta de la URL y puede quedar en historial y registros. Ocultar ese parámetro en registros y evitar compartir enlaces o capturas. Probar que otras rutas sigan privadas.

## Orden y dependencias

La base de F1 (e259d73) añade 14 migraciones de Reventa desde 20261217090000 hasta 20261229090000. F1 reordenó la fiscal a 20261230090000. El análisis siguiente describe las ramas antes del merge. En una base vacía 20261218090000_resale_product_min_profit precede por nombre a 20261218090000_workshop_fiscal_sandbox de B, seguida por 20261219090000_resale_crm_links. Coincide la fecha, los directorios son distintos. Reventa agrega ResaleProduct.minProfitMxn y ninguna de sus migraciones modifica tablas Workshop. B agrega claveProdServ, claveUnidad y objetoImp a WorkshopQuoteItem, WorkshopOrderItem y WorkshopPart y crea OrganizationFiscalConfig, CustomerFiscalData, WorkshopInvoice, WorkshopInvoiceItem y WorkshopInvoiceEvent. B también crea el índice único Customer_organizationId_id_key sobre Customer(organizationId, id), tabla compartida del CRM. No colisiona con A. Medir tiempo de construcción y bloqueo de escrituras en una copia representativa. Revisar restricciones SQL, índice parcial de factura activa y claves foráneas además del esquema Prisma.

Integrar y revisar el flujo de CI .github/workflows/workshop-fiscal-sandbox.yml, la configuración de navegador playwright.fiscal.config.ts y la comprobación local scripts/check-workshop-fiscal-sandbox.ts. Verificar que solo usen bases desechables y proveedores simulados.

B no cambia manifiesto ni bloqueo de paquetes. Mantener exceljs de A. B utiliza el adaptador FiscalProvider para Facturapi. Según FACTURACION_2A.md en B, los nombres de configuración son WORKSHOP_FISCAL_SANDBOX_ENABLED, WORKSHOP_FISCAL_WOLF_ORG_ID, WORKSHOP_FISCAL_ENCRYPTION_KEY, WORKSHOP_FISCAL_SHARE_KEY, WORKSHOP_FISCAL_SANDBOX_ISSUERS, FACTURAPI_TEST_KEY_<alias> (ejemplo de nombre FACTURAPI_TEST_KEY_WOLF) y NEXT_PUBLIC_APP_URL. Para pruebas aisladas revisar DATABASE_URL y FISCAL_E2E_DISPOSABLE. No configurar secretos aquí.

## Cobertura y brechas

| Flujo | Estado y trabajo pendiente |
|---|---|
| Ingreso PUE | PASA (revisión). Solo MXN, IVA 16 %, objeto 02, orden lista o entregada, saldo cero y cobros confirmados contra Caja. Validar claves por concepto, adicionales, redondeo, tarjeta y pagos mixtos. Bloquear tratamientos incompatibles. |
| Timbrado de prueba | NO PROBADO. Falta acreditar el vínculo emisor y cuenta de prueba, emisión, UUID, XML, PDF, correo y cancelación con el proveedor en entorno separado autorizado. El certificado local no acredita alta remota. Sin llamadas externas en TEST. |
| PPD | FALTA. Revisar la restricción fiscal_income_pue_only y la exigencia de saldo cero. Diseñar crédito, vencimiento, saldo y método independientes de la entrega. |
| Complemento de pago | FALTA. Vincular cobros confirmados con UUID de facturas, parcialidad, aplicación por documento, saldo anterior y restante. Evitar duplicados al reintentar y conciliar reversos. |
| Anticipos | FALTA. Distinguir abono operativo de anticipo fiscal según contador. Registrar emisión, aplicación y remanente sin duplicar ingreso. |
| Notas de crédito | FALTA. Modelar egreso relacionado con UUID original, motivo, impuestos y límite acumulado. Una devolución en Caja por sí sola no emite documento. |
| Global | FALTA. Definir periodo y receptor con contador, congelar operaciones elegibles y excluir las ya facturadas. Resolver solicitud individual posterior y concurrencia. |

## Secuencia propuesta para una integración futura

1. Actualizar referencias y repetir comparación en rama temporal autorizada. Mantener apagada la función. Inventariar historial aplicado en copias desechables. En una base con Reventa aplicada hasta 20261228, prisma migrate deploy aplicaría la fiscal pendiente después de Reventa, pese a su fecha anterior. Si no se aplicó en ninguna base persistente, renombrar el directorio fiscal antes de integrar con una marca posterior a la última existente y actualizar referencias. Si ya se aplicó, preservar nombre y checksum para evitar repetir DDL. Ensayar entonces la aplicación tardía en una copia, comparar con instalación limpia y comprobar historial y esquema con migrate dev solo en base desechable. Detener la integración si difieren. El orden por sí solo no demuestra divergencia de esquema. Ver [flujos de Prisma](https://www.prisma.io/docs/orm/prisma-migrate/workflows/development-and-production).
2. Resolver ambos conflictos como se indica arriba. Validar y regenerar Prisma. Comparar instalación desde cero y actualización desde A con PostgreSQL desechable, incluyendo datos previos, índices y restricciones. Detenerse ante diferencias.
3. Ejecutar pruebas fiscales unitarias, de integración y e2e/workshop-fiscal.spec.ts con proveedor simulado y red bloqueada. Probar acceso cruzado, dueño inactivo, suplantación, doble clic, revisión obsoleta, caída tras envío y cancelación. Ante resultado incierto conciliar antes de reintentar para evitar doble timbrado.
4. Revisar con Reynol y su contador qué emisores, conceptos, impuestos, medios de cobro y casos históricos se aceptan. ¿Se limita el piloto a PUE? ¿Qué prioridad tienen crédito, anticipos y global? ¿Qué política de cancelación y sustitución validan?
5. Separar la prueba externa del entorno TEST y exigir autorización previa para cualquier servicio o costo. Para uso real exigir aprobación explícita de ambos y revisión de evidencias. Si falla, desactivar emisión, preservar folios y eventos, conciliar intentos abiertos antes de retomar la vía externa.
