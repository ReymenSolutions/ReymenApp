# Base de datos

La migración `20261120170000_workshop_foundation` agrega el enum `WORKSHOP`, estados y modelos Workshop. La segunda, `20261120180000_workshop_folio_counter`, agrega contadores de folio, fotos privadas, datos de entrega y llaves de idempotencia de compra/caja. La tercera, `20261123160000_workshop_landing_requests`, agrega `WorkshopLeadRequest` para conservar cada solicitud y sus datos de vehículo ligada a un `Lead` del CRM. La cuarta, `20261123170000_workshop_authorized_lines`, agrega una clave de idempotencia única por organización a `WorkshopOrderItem`. La quinta, `20261123180000_workshop_service_catalog`, agrega servicios editables con nombres bilingües y costo/precio netos opcionales. Son aditivas; no modifican registros existentes. Se aplicaron solo a una base PostgreSQL desechable; no se han ejecutado en una base real.

Los modelos guardan `organizationId`. Hay índices por organización, folio, vehículo y fecha. El stock se deriva sumando movimientos; `WorkshopPart` no contiene una existencia editable. Una cotización de borrador carece de folio hasta emitir el PDF con los campos requeridos. La orden exige una cotización origen. `costoTotalNeto` y `utilidadNeta` permanecen nulos cuando faltan costos, evitando utilidades ficticias.

Antes de abrir flujos adicionales se deben reforzar y probar todas las referencias cruzadas entre organización, cliente, vehículo, refacción, compra y orden. Las claves foráneas por ID no sustituyen esa validación de tenant.


## 9 diciembre 2026 — Facturación Fase 2A sandbox

Migración `20261218090000_workshop_fiscal_sandbox`: OrganizationFiscalConfig por organización/RFC, CustomerFiscalData ligado al CRM, WorkshopInvoice, WorkshopInvoiceItem y WorkshopInvoiceEvent. Relaciones compuestas impiden cruzar tenants; identidad por orden y folios transaccionales. Campos SAT opcionales en líneas/partes; no altera precios históricos. Constraints bloquean ambiente productivo y tipos fuera de fase.

Detalle de operación, variables, decisiones y pendientes: [FACTURACION_2A.md](FACTURACION_2A.md). Auditoría previa: [FACTURACION_2A_AUDITORIA.md](FACTURACION_2A_AUDITORIA.md).


### Cierre técnico independiente — Fase 2A

La revisión de borrador reutiliza invoice/folio e incrementa revision. Se usa leaseUntil también como fencing de escritura: respuestas de intentos vencidos no sobrescriben el estado nuevo. El snapshot se coteja contra las líneas/cobros/emisor antes de primera emisión. Sin nueva migración ni cambios a datos productivos en este cierre. Ver [FACTURACION_2A.md](FACTURACION_2A.md) para reproducir pruebas y lista de insumos externos.
