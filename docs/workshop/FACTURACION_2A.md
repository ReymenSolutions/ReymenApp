# CFDI 4.0 — Fase 2A sandbox (Taller Wolf)

Implementación de desarrollo, desactivada por defecto. No autoriza producción ni acredita timbrado real contra Facturapi. El adjunto y la auditoría previa rigen el alcance. Next.js instalado: 16 App Router.

## Alcance y operación

Owner vigente de Wolf (sesión directa, sin suplantación) → Talleres → Facturación (entre Caja y Configuración) → Configuración fiscal. Un registro por RFC y organización permite preparar varios emisores sin compartir credenciales. No se habilitan otros clientes por instalar la migración. Órdenes listas/entregadas, con saldo cero y cobro confirmado reconciliado contra Caja, muestran Facturar. La factura usa las líneas actuales de la orden, incluidos adicionales autorizados, nunca solamente el encabezado de cotización. Un aviso pendiente del mecánico no es un pago.

Los datos fiscales se guardan en el Customer existente del CRM. Preparar reserva folio y persiste vista previa sin emitir; timbrar exige confirmación adicional. Las correcciones en borrador y después de rechazo conservan captura, identidad de factura y folio. Cada revisión reinicia la confirmación; el servidor rechaza confirmar una revisión vieja. Antes de la primera emisión se revalidan estado, cobros, conceptos y emisor frente al snapshot. El receptor/emisor y los conceptos emitidos son snapshots privados.

PUE/MXN/ingreso e IVA 16% objeto 02 son los tratamientos implementados; no se inventan otros tratamientos ni se convierten silenciosamente órdenes sin IVA. Servicios 78181500/E48 y refacciones H87 son propuestas editables; la clave de refacción no se inventa a partir de un rango. Se puede clasificar cada concepto antes de preparar. Caja distingue TARJETA, no crédito/débito: se elige 04/28 al facturar cada operación y se verifica con el contador. Empates de cobros mixtos se bloquean para revisión. El tratamiento de anticipos fiscales/PPD no está implementado; la evidencia de pago histórico debe revisarse con contador antes de uso real.

## Variables de entorno (servidor, sin valores secretos en el repo)

- `WORKSHOP_FISCAL_SANDBOX_ENABLED=true`: activa solo el piloto de prueba.
- `WORKSHOP_FISCAL_WOLF_ORG_ID`: ID exacto de Wolf, además se verifica slug `taller-wolf`, organización activa y módulo WORKSHOP.
- `WORKSHOP_FISCAL_ENCRYPTION_KEY`: 32 bytes expresados como 64 caracteres hex, externa a la BD. Respaldar por canal seguro. Versión del sobre v1; no cambiar esta llave sin recifrar los CSD previamente.
- `WORKSHOP_FISCAL_SHARE_KEY`: otra llave de 32 bytes hex para enlaces de archivos de 15 minutos. Su rotación invalida enlaces previos.
- `FACTURAPI_TEST_KEY_WOLF`: clave **de prueba** de la organización Facturapi; el adaptador exige prefijo `sk_test_`. No clave de usuario de plataforma ni live key.
- `WORKSHOP_FISCAL_SANDBOX_ISSUERS`: JSON array de asociaciones confiables `{organizationId,rfc,providerOrganizationId,credentialEnvRef}`. Cada referencia apunta al nombre de una variable `FACTURAPI_TEST_KEY_*`, jamás al secreto dentro del JSON o la BD. La misma referencia no puede pertenecer a dos organizaciones/RFC. El Owner no puede elegir libremente una credencial ajena desde navegador. Verificar correspondencia de key/RFC/ID en el dashboard sandbox antes de habilitar.
- `NEXT_PUBLIC_APP_URL`: URL pública HTTPS correcta de Reymen para enlaces compartidos.

No se crearon cuentas, organizaciones remotas, planes ni claves. Sin credenciales configuradas, el flujo permanece bloqueado. El adaptador está separado mediante FiscalProvider para reemplazarlo posteriormente.

## CSD y archivos

Carga Owner de cer/key de prueba en Configuración. Valida límites (32 KiB por archivo), RSA >=2048, vigencia, RFC en sujeto y correspondencia criptográfica del par usando PKCS8 cifrado. Cifra cada archivo y contraseña con AES-256-GCM, IV aleatorio, etiqueta y AAD organización/RFC/campo. Las vistas solo seleccionan serial y vencimiento; jamás devuelven contraseña o ciphertext. Limpia buffers de entrada cuando termina. La comprobación local no equivale a validación de padrón, revocación ni cadena SAT, ni garantiza por sí sola distinguir CSD de FIEL. Estos controles deben completarse con el PAC antes de producción.

**No se sube CSD al PAC en esta fase sandbox**: su endpoint de certificados requiere credenciales live/user, expresamente prohibidas en esta entrega. Las emisiones sandbox usan los certificados de prueba del PAC. No se presenta la carga local como configuración remota completada.

PDF y XML originales recibidos del PAC se conservan privados en PostgreSQL (`Bytes`, máximo 12 MiB por archivo), siguiendo el precedente de fotos privadas del repo. No hay bucket externo asumido ni archivos en public/. Descarga autenticada Owner o enlaces HMAC temporales limitados a archivo, factura, organización y vencimiento. El reenvío por correo llama al PAC; WhatsApp prepara enlaces y abre un borrador que el operador envía. Auditoría distingue preparar enlaces de una entrega efectiva.

## Idempotencia y conciliación

Identidad de operación vinculada a orden (compartida con su cotización convertida). Transacción bloquea orden/emisor y reserva folio. Índice parcial de PostgreSQL permite una sola factura no cancelada por orden y conserva todas las canceladas. Otro timbrado tras cancelación puede preparar un nuevo comprobante sin borrar historial. No se implementa un asistente de sustitución para emitir simultáneamente dos comprobantes de la misma orden: motivo 01 exige UUID sustituto previamente emitido/validado por el operador.

Estado ENVIANDO usa lease de 90 segundos; solo un proceso reclama la operación. El vencimiento también funciona como fencing: un trabajador viejo no puede sobrescribir el resultado de un intento nuevo con su respuesta tardía. Clave idempotente y payload congelados sobreviven al timeout. Se consulta Facturapi por external_id antes de emitir. Un 409 idempotency_key_in_use se trata como incierto, no como rechazo corregible. Después de 90 segundos, Conciliar recupera el documento con la misma operación. Respuesta pendiente sigue INCIERTA. Solo rechazos HTTP 400/422 de creación permiten corregir y preparar nueva revisión. No se registra el payload de errores del PAC ni la contraseña en logs.

Respuestas exigen `livemode=false`, ID de organización PAC coincidente y total exacto. Se guardan UUID/PDF/XML solo con documento válido y total idéntico; diferencias se retienen como inciertas para conciliación. Cancelación solicitada no implica cancelación aceptada: consultar hasta confirmación; conservar originales y eventos. Se conserva motivo/UUID al recargar. Si una solicitud nunca llegó al PAC (estado remoto none), puede reenviarse con el mismo motivo tras 90 segundos; no se vuelve a enviar mientras esté pendiente en el PAC. Si el resultado queda desconocido o el PAC mantiene un conflicto, revisión manual; no cambiar claves para forzar otro CFDI.

## Pendientes antes de afirmar aceptación completa

- Ejecutar timbrado, descarga, correo y cancelación **reales en sandbox de Facturapi** con las credenciales de prueba de Reynol; no confundir simulaciones de pruebas con CFDI emitidos.
- Probar el contrato con las credenciales reales **de sandbox** por emisor. Contrato revisado con documentación pública: https://docs.facturapi.io/api/ (idempotencia, taxability, facturas y cancelación). Crear factura ya valida información del receptor según ese contrato; no se agrega una llamada separada al endpoint de padrón que requiere LiveKey, ni se crean clientes remotos adicionales. En sandbox esto no acredita validación real ante SAT.
- Validación de padrón/SAT y certificación del tratamiento fiscal con contador.
- Emisión desde cotización sin orden no aplica: Caja no contiene pagos de cotizaciones independientes. Se debe convertir y cobrar la orden; acceso desde cotización convertida apunta a su misma orden.
- Producción requiere trabajo adicional deliberado: hoy se bloquea en aplicación y constraints SQL, no se activa cambiando un selector de UI.

## Datos necesarios de Wolf para futura producción

RFC, razón social exacta, régimen fiscal, CP fiscal/lugar de expedición, serie y folio inicial sin colisión, CSD vigente entregado por canal seguro (nunca chat/WhatsApp), validación del contador de claves SAT/unidades/objeto/IVA/usos y cobros. También confirmar política de tarjetas/anticipos, operación PAC, conservación y canal efectivo de envío. No se contrataron ni cotizaron servicios para Casa/Grupo Carvallo, retail, global ni autofacturación.

## Verificación local de esta entrega

- Migraciones completas aplicadas desde cero en PostgreSQL 16 desechable; segunda base vacía usada para verificar el índice parcial final.
- 56 pruebas en 10 archivos: dominio fiscal, concurrencia con PostgreSQL, cifrado/certificado sintético, permisos, formularios, dinero, pestañas y regresión de acciones de Talleres.
- `npm run typecheck`, ESLint de archivos afectados y `npm run build`: correctos.
- Doble clic emite una sola vez con proveedor simulado; timeout se recupera sin segunda emisión; rechazo conserva captura; eventos ajenos fallan por FK compuesta; cancelación espera aceptación y conserva archivos.
- 8 pruebas Playwright autenticadas en Chromium con preferencias globales reales: 390/1440 px, claro/oscuro, contraste de Timbrada >=4.5:1, sin desbordamiento, receptor persistente, revisión de borrador, CSD sintético cifrado y contraseña borrada/no devuelta, motivo de cancelación persistente, descarga sin sesión con firma y rechazos de mecánico/otro negocio. Capturas sintéticas como artefacto de CI.
- No se ejecutaron llamadas reales al PAC ni pruebas de entrega efectiva por correo/WhatsApp. No se crearon clientes, citas, órdenes ni facturas en bases reales.


## Reproducir la aceptación y revisar configuración

La aceptación automatizada no necesita información de Wolf ni credenciales PAC. Requiere una base PostgreSQL **vacía y desechable** llamada exactamente `fiscal_browser_test` en localhost/127.0.0.1. El guard impide ejecutarla contra dominios remotos o bases con otros nombres. No es un seed de la aplicación. Usar la URL local de esa base para migración y prueba:

```bash
DATABASE_URL='<URL local de fiscal_browser_test>' npx prisma migrate deploy
DATABASE_URL='<URL local de fiscal_browser_test>' FISCAL_E2E_DISPOSABLE=true npx playwright test --config=playwright.fiscal.config.ts
```

`playwright.fiscal.config.ts` inicia y apaga su servidor local con llaves sintéticas aleatorias en memoria; nunca crea cuenta PAC ni timbra. En equipos sin navegador instalado: `npx playwright install chromium`. La suite normal omite estos tests si no está el flag de base desechable. `.github/workflows/workshop-fiscal-sandbox.yml` repite la aceptación con un PostgreSQL nuevo y publica capturas sin datos reales.

Preflight operativo de solo lectura, sin imprimir valores secretos:

```bash
npx tsx scripts/check-workshop-fiscal-sandbox.ts
npx tsx scripts/check-workshop-fiscal-sandbox.ts --database
```

El proceso debe recibir las variables del entorno seguro del servidor. La primera opción no abre la BD; la segunda verifica organización, módulo y emisores sin escribir. Un OK solo confirma configuración local, no un timbrado. Los únicos insumos externos para completar la aceptación PAC son la organización/clave de **prueba** y sus datos de emisor de sandbox; no hace falta CSD real ni datos fiscales reales de Wolf para esa prueba.

## Límite de avance independiente

Código, migración, controles locales, UI autenticada y aceptación sin PAC terminados para revisión en PR #217. Continúa bloqueado el timbrado/descarga/correo/cancelación contra Facturapi sandbox hasta cargar la clave de prueba y su asociación de emisor en variables seguras. La validación fiscal efectiva del cliente, su CSD real y la operación productiva requieren los datos y aprobación del contador enumerados arriba. No se habilitó ni desplegó facturación productiva.

El permiso fiscal verifica el Owner activo en la base en cada operación, además de la sesión y el módulo; una suplantación administrativa no puede timbrar ni acceder a estos datos. Los importes se comprueban por concepto, no solo por total.

Una asociación PAC de un emisor con borradores sin enviar puede corregirse conservando folios. Tras cualquier intento de emisión se bloquea esa identidad hasta conciliar. Una referencia PAC previa nunca se convierte en una revisión nueva por un rechazo posterior. El creador original se conserva y cada corrección se audita con su propio actor.
