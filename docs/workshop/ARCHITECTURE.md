# Arquitectura

- `WORKSHOP` es un `PlatformModule` activado por organización con `OrganizationModule`.
- `/portal/workshop` obtiene organización de la sesión y exige `requireModule`. Las acciones exigen además `assertModuleEnabled` y rol, y buscan los IDs por `organizationId`.
- `Customer` sigue siendo el titular CRM; `WorkshopVehicle` y los trabajos enlazan su ID. `Lead` de la futura landing deberá convertirse al Customer existente sin recaptura.
- Los precios y costos se guardan netos como `Decimal`; `src/lib/workshop/money.ts` calcula IVA y totales. Nunca se deben aceptar importes calculados por el navegador como fuente final.
- El esquema es la base, pero las operaciones pendientes deben encapsular movimientos de inventario, compras, caja y cambios de estado en transacciones, con bloqueo/idempotencia donde corresponda.
- No hay todavía carga de fotos ni generador PDF. La UI actual es una base protegida, no un MVP operable.

La auditoría previa y diferencias respecto al prompt están en [FASE0_AUDITORIA.md](./FASE0_AUDITORIA.md).


## 9 diciembre 2026 — Facturación Fase 2A sandbox

Nuevo dominio `src/lib/workshop/fiscal`: guarda fiscal, snapshot Decimal, cifrado autenticado, enlaces temporales, FiscalProvider y adaptador Facturapi. Operación idempotente con lease/conciliación; no modifica el flujo operativo de Talleres. PDF/XML privados en PostgreSQL, sin bucket asumido.

Detalle de operación, variables, decisiones y pendientes: [FACTURACION_2A.md](FACTURACION_2A.md). Auditoría previa: [FACTURACION_2A_AUDITORIA.md](FACTURACION_2A_AUDITORIA.md).


### Cierre técnico independiente — Fase 2A

Nueva suite dedicada `playwright.fiscal.config.ts`/workflow fiscal con PostgreSQL desechable y llaves efímeras. Colores fiscales CSS scoped responden a la clase global .dark; no existe control local de tema. Guard del proxy permite solo la ruta exacta de archivos con token; la ruta verifica firma, vencimiento, organización activa y módulo. Ver [FACTURACION_2A.md](FACTURACION_2A.md) para reproducir pruebas y lista de insumos externos.
