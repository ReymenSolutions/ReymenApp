# Facturación 2A — auditoría previa, 9 diciembre 2026

Estado: auditoría de código terminada; implementación y validación de sandbox pendientes. No representa una función disponible ni autoriza timbrado productivo.

Base revisada: `origin/main` c41290b. Fuentes: adjunto «Facturación integrada en Reymen — spec y prompt para Codex o Claude», spec original `reymen-talleres-spec.md`, `FASE0_AUDITORIA.md`, `PROGRESS.md`, esquema Prisma y código de Talleres. Solo Taller Wolf; sin retail, Casa/Grupo Carvallo, factura global, PPD, complementos ni egresos.

## Hallazgos y diferencias antes de implementar

| Área | Evidencia actual | Tratamiento requerido en 2A |
| --- | --- | --- |
| Framework | `package.json`: Next 16; App Router existente | Seguir documentación instalada, sin downgrade a Next 15 |
| Módulo | `src/lib/modules.ts`: `requireModule` redirige páginas, `assertModuleEnabled` rechaza acciones | Reutilizar patrón; sesión, rol y organización en cada operación, no solo pestaña |
| Permisos | `getWorkshopContext` y `requireWorkshopOwner` permiten OWNER, ADMIN y SUPER_ADMIN en finanzas | No reutilizar esa autorización como Owner estricto. Crear guarda fiscal OWNER, también para datos fiscales, archivos y CSD |
| Dinero | `money.ts`: Decimal, neto, IVA 16%, ajuste en última línea con importe positivo | Reutilizar netos existentes; no convertir precios a bruto ni recalcular ventas históricas |
| IVA opcional | `WorkshopQuote.incluyeIva` permite cotizar sin IVA | No imponer 16% retroactivamente a esas órdenes; bloquear discrepancia en preview hasta resolverla explícitamente |
| Referencia 4,400 | Los netos impresos del spec original suman 3,793.11; `netFromGrossReference` reparte el redondeo y obtiene 3,793.10 + 606.90 | Mantener prueba de referencia y comprobar factura contra líneas reales; no importar ejemplo como operación real |
| Orden | Copia líneas de cotización, admite adicionales autorizados; no tiene subtotal/IVA/total propios | Facturar snapshot de líneas vigentes de orden, incluidos adicionales; nunca tomar solo el total original de cotización |
| Cobro | `postOrderPayment` bloquea orden, crea ingreso idempotente, incrementa `anticipo` y reduce `saldo`; existen egresos por devolución | Reconciliar ingresos menos devoluciones y total antes de PUE. `anticipo` no equivale por nombre a un pago parcial exclusivamente |
| Avisos del mecánico | `WorkshopPaymentNotice` no es cobro hasta confirmación | No inferir cobro fiscal de un aviso pendiente |
| Forma de pago | Caja distingue EFECTIVO, TRANSFERENCIA y TARJETA | Efectivo/transferencia pueden mapearse a catálogo SAT; TARJETA no distingue crédito/débito. Exigir selección/configuración válida, no asumir 04 o 28 |
| Cotización pagada | Cobros se vinculan a orden, no a cotización independiente | Acceso desde cotización convertida reutiliza su orden y la misma identidad fiscal; no inventar pago en cotización aprobada sin orden |
| CRM | `Customer` enlazado por customerId; `Lead` es prospecto. CP actual es postal genérico | Agregar perfil fiscal a Customer sin duplicar personas; no asumir que CP postal es fiscal ni que nombre comercial es razón social |
| Claves SAT | No existen campos claveProdServ/claveUnidad/objetoImp en líneas/partes | Agregar campos opcionales y propagar inventario → cotización → orden → snapshot fiscal. Rango de refacciones no es una clave elegible por sí mismo |
| Archivos | Fotos privadas en PostgreSQL, PDFs de orden generados al descargar; no hay almacén fiscal privado firmado confirmado | Definir conservación de originales PAC, sin usar `public/`. Descargas autenticadas no equivalen a enlaces públicos firmados para reenvío |
| PAC/CSD | Sin proveedor fiscal ni flujo CSD en Talleres | Nuevo adaptador intercambiable, credenciales en entorno, cifrado con llave externa a BD, validación RFC/vigencia y correspondencia cer/key |
| Cancelación | No existe estado fiscal ni flujo SAT | No marcar CANCELADA por enviar solicitud; esperar estado confirmado del PAC. Motivo 01 exige UUID sustituto |

## Diseño necesario

- Configuración identificada por organización y RFC; referencia externa de organización del PAC separada del ID interno. No una API key global que termine facturando con el RFC de otro tenant.
- Factura con snapshots de emisor/receptor/conceptos, folio reservado transaccionalmente y vínculo único de operación origen. Una orden y su cotización no crean identidades de timbrado distintas.
- Estados internos deben poder representar envío pendiente o resultado incierto. Un timeout no demuestra rechazo: conciliar contra el PAC antes de volver a emitir. Un simple botón deshabilitado o `ERROR` no satisface idempotencia.
- Corrección de rechazo fiscal conserva captura; una factura emitida conserva su snapshot aunque después cambie el CRM. Auditoría con respuestas saneadas, nunca contraseña, CSD, llaves ni respuesta PAC completa sin filtrar.
- CSD: cifrado autenticado con contexto organización/RFC, versión de llave y rotación prevista; límites de carga y comprobación de par criptográfico. Validar formato RFC no equivale a validar padrón SAT.
- XML/PDF: guardar originales privados; tokens de descarga/reenvío limitados a organización, factura, archivo y expiración. No registrar reenvío exitoso cuando solo se abrió WhatsApp.
- Alcance piloto debe estar desactivado por defecto y limitado al ID exacto de Wolf configurado en servidor, además de WORKSHOP y OWNER. Estructura multi-tenant no implica habilitar a todos los clientes.
- Sandbox obligatorio en esta entrega; selección visual de producción no debe habilitar timbrado real. No contratar servicios ni crear cuentas.
- Temas heredados de preferencias globales, sin toggle local. Sin copiar estados ni colores ilegibles del módulo de citas.

## Verificaciones de aceptación pendientes

Migración sobre PostgreSQL desechable; aislamiento mediante relaciones compuestas y pruebas negativas; OWNER frente a ADMIN/AGENT; ejemplo 3,793.10 + 606.90; doble clic concurrente; timeout con resultado incierto; rechazo corregible sin perder captura; folios sin colisión; cancelación pendiente/confirmada; descarga y enlaces expirados/ajenos; CSD cifrado, inválido, vencido y de RFC ajeno; persistencia de claves SAT al convertir y agregar líneas; UI global clara/oscura.

## Datos pendientes para pruebas y producción

Sandbox: credenciales de prueba de Facturapi por entorno seguro, organización/RFC y CSD de prueba conforme al contrato vigente de su API. No solicitar secretos por chat ni usar una cuenta real de producción.

Producción, fuera de esta implementación: RFC, razón social exacta, régimen, CP fiscal, serie y folio inicial sin colisiones, CSD vigente por canal seguro, validación del contador sobre claves/unidades/objeto/IVA/uso CFDI y tratamiento de cobros, definición crédito/débito, almacenamiento privado y canal efectivo de envío. Precios o planes del PAC citados en el adjunto no son contratación ni cotización confirmada.
