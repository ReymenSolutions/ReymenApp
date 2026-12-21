# Seguridad y autorización

- Toda lectura del portal debe filtrar por `organizationId` de sesión y exigir el entitlement `WORKSHOP`.
- Las acciones de escritura vuelven a comprobar módulo, rol y pertenencia de cada ID. No deben confiar en las guardas de página.
- Dueño: costos, utilidad, precios y caja. Mecánico probable: solo datos operativos, sin campos financieros. El segundo usuario no se crea hasta confirmación.
- El PDF de cotización se sirve solo tras autenticación, con consulta limitada a la organización y campos visibles al cliente; no selecciona costo ni utilidad. La carga de fotos limita el cuerpo antes de parsear el multipart; las fotos se normalizan a JPEG sin EXIF, se guardan privadas en PostgreSQL y se sirven con autorización por organización y `Cache-Control: private, no-store`.
- Una línea de trabajo adicional requiere autorización registrada. Su clave de solicitud única por organización evita cargos e inventario duplicados ante reintentos concurrentes. Entrega con saldo exige crédito explícito. El estado `ENTREGADA` no puede reabrirse para edición.
- La landing permanece cerrada hasta que `WORKSHOP_WOLF_LANDING_ENABLED=true`, `WORKSHOP_WOLF_ORG_ID` sea el ID exacto de la organización, `WORKSHOP` esté activo y exista el archivo limpio `public/taller-wolf-logo-limpio.png`. Su POST exige mismo origen, límite por IP, cuerpo máximo, campo trampa, validación e idempotencia. Los datos públicos nunca contienen un `organizationId` seleccionable por el visitante.
- El teléfono de una solicitud pública no está verificado. Crear su Lead no enlaza automáticamente conversaciones ni clientes previos que compartan ese número. Para vincularla a un cliente y vehículo, el operador debe confirmar que verificó la identidad; la acción lo exige en servidor y lo registra en auditoría.

Hay pruebas negativas de rol y organización para órdenes, inventario, compras, caja, PDF, fotos y servicios. El escaneo formal de seguridad no pudo ejecutarse porque su herramienta MCP no está disponible en este entorno; se hizo revisión manual de las rutas nuevas y se corrigió el enlace de identidad no verificada descrito arriba. Falta la aceptación integral del MVP y una revisión independiente antes de habilitar el módulo para clientes.


## 9 diciembre 2026 — Facturación Fase 2A sandbox

FiscalAccess exige sesión OWNER, WORKSHOP activo, flag sandbox e ID/slug exactos de Wolf. Credencial por RFC asociada en entorno confiable y respuestas PAC verificadas por organización/livemode. CSD cifrado AES-256-GCM con AAD tenant/RFC/campo; contraseña nunca retorna. Descargas privadas, tokens con expiración y guardas por tenant. Producción y credenciales live bloqueadas. Validación local CSD no sustituye padrón/revocación SAT.

Detalle de operación, variables, decisiones y pendientes: [FACTURACION_2A.md](FACTURACION_2A.md). Auditoría previa: [FACTURACION_2A_AUDITORIA.md](FACTURACION_2A_AUDITORIA.md).


### Cierre técnico independiente — Fase 2A

Aceptación autenticada verificó denegación a AGENT y Owner de otro negocio, 404 ante firma alterada/archivo distinto, cifrado de un CSD sintético y ausencia de contraseña en HTML. Los endpoints de capacidad se limitan en el proxy a PDF/XML y siempre verifican autorización en ruta. Credenciales PAC ligadas por RFC y organización remota, sin reutilización entre identidades. Preflight no imprime secretos. Ver [FACTURACION_2A.md](FACTURACION_2A.md) para reproducir pruebas y lista de insumos externos.

Owner fiscal exige usuario vigente en BD y sesión directa; no suplantación. Verificadas revisiones, lease fencing y consistencia por concepto antes de enviar al PAC.
