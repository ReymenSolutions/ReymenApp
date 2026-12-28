# Arquitectura

Reventa es un módulo aparte (`RESALE`) dentro de ReymenApp. Usa las piezas que ya existen (Prisma, AuditLog, Task, Lead, módulos comerciales, rate limit, sharp para fotos y el reloj de automatizaciones) y no depende del módulo RETAIL, que no está en `main` (ver DECISIONS.md, D1).

## Capas

```
UI (server components + client components)      src/app/(portal)/portal/reventa/**, src/components/resale/**
  │  server actions con sesión + rol + módulo     src/actions/resale.ts
  ▼
Servicios de dominio (filtran por organizationId) src/lib/resale/*.ts
  │  pricing.ts      motor determinístico (puro)
  │  validator.ts    validador de mensajes al cliente (puro)
  │  inventory.ts    productos, precio aprobado, apartados, ventas, merma
  │  marketplace.ts  Marketplace asistido (enlace, texto, tareas)
  │  replies.ts      interesados y respuestas sugeridas (plantillas)
  │  summary.ts      resumen de «Hoy»
  │  link-price.ts   leer el precio de la página que pegó la usuaria (JSON-LD/metas), con protección SSRF
  │  excel-export.ts export «Control de reventa» (exceljs): 3 hojas con fórmulas vivas
  │  crm.ts          enlace de interesados con Leads del CRM (si la organización tiene CRM)
  │  description.ts  «Generar descripción»: IA de la plataforma + validador, con plantilla de respaldo
  │  agent.ts        Fase 2: contrato del agente (catálogo, respuesta, validación, apartado, antifraude)
  │  catalog-feed.ts Fase 2: feed CSV para el catálogo de Meta
  │  reports.ts      Fase 3: reportes y recomendaciones con reglas fijas
  ▼
Postgres (Prisma) con CHECK e índices parciales    prisma/migrations/20261217090000_resale_pilot
```

## Rutas HTTP

| Ruta | Autenticación | Uso |
|---|---|---|
| `POST /api/resale/products/[id]/photos` | sesión + Origin + módulo | Sube una foto. sharp la normaliza: la gira, la reduce a 1600 px y le quita el EXIF (incluido el GPS) |
| `GET/DELETE /api/resale/photos/[id]` | sesión + módulo | Ver la foto (`?size=thumb`) o borrarla |
| `GET /api/v1/resale/catalog?orgId=` | `X-Api-Key` = `n8nWebhookSecret` | Fase 2: catálogo para el agente, sin costo ni piso |
| `POST /api/v1/resale/agent?orgId=` | `X-Api-Key` | Fase 2: `reply`, `validate`, `reserve`, `scan`, `product_shared` y `describe` (botón de WhatsApp) |
| `GET /api/resale/export` | sesión + rol con costos + módulo | Descarga el Excel «Control de reventa» |
| `GET /api/resale/feed/[token]` | llave secreta en la ruta | Fase 2: CSV para Meta Commerce Manager |
| `GET /api/resale/feed/[token]/photos/[photoId]` | llave secreta | Foto de portada que usa el feed |

`src/proxy.ts` deja pasar sin sesión solo `/api/resale/feed/` (se autentica con su llave). `/api/v1/*` ya estaba excluido porque se autentica con `X-Api-Key`.

## Concurrencia e idempotencia

- **Apartar y vender:** se usa un `UPDATE` condicional en SQL (`quantityOnHand - quantityReserved >= qty`). Si no afecta exactamente una fila, la operación falla. Además existe el `CHECK` `ResaleProduct_stock_check` en la base de datos.
- **Ventas y apartados:** llevan una `idempotencyKey` única por organización. Un reintento devuelve el mismo registro, y si choca con un P2002 se resuelve leyendo de nuevo.
- **Apartados del agente:** la llave es `sha256(orgId:externalMessageId)`, así que un webhook repetido no aparta dos veces.
- **Precio vigente:** el índice único parcial `ResaleApprovedPrice_one_current_per_product` (`supersededAt IS NULL`) asegura que haya uno solo.
- **Consecutivos de SKU (`RV-0001`) y de folio (`V-0001`):** se generan con `INSERT … ON CONFLICT DO UPDATE … RETURNING` sobre `ResaleCounter`.

## Auditoría

Cada cambio de stock deja un `ResaleMovement` y un `AuditLog` (`tx.auditLog.create`) en la misma transacción. Las acciones auditadas empiezan con `resale.`: `product.create`, `price.approve` y `price.change` (guardan el precio anterior y el motivo), `reservation.create`, `reservation.expire`, `sale.create`, `sale.cancel`, `marketplace.task`, `agent.message.blocked`, entre otras.

## Vencimiento de apartados

`expireReservations()` corre en dos momentos:

1. En el reloj del VPS, `runAutomationTick` (cada 5 minutos, dentro de un try/catch).
2. Al abrir `/portal/reventa` o la ficha de un producto, de forma perezosa y solo para esa organización.

Cada apartado vencido se libera en su propia transacción, con su movimiento y su auditoría.
