# Base de datos

Las migraciones son `20261217090000_resale_pilot` (todo el módulo), `20261218090000_resale_product_min_profit` (una columna nueva) `20261219090000_resale_crm_links` (tres columnas de texto opcionales: `ResaleInquiry.opportunityId`, `ResaleReservation.taskId` y `ResaleOffer.taskId`, para ligar oportunidades y tareas del CRM), `20261220090000_resale_round3_data_fix` (solo datos: portadas, publicaciones a reactivar y tareas de cobro duplicadas) `20261220090100_resale_listing_description` (columna opcional `ResaleProduct.listingDescription`) `20261221090000_resale_inquiry_identity` (`ResaleInquiry.contactPhoneKey` con índice único parcial por negocio + producto + teléfono, y `ResaleReservation.depositMxn`) y `20261222090000_resale_inquiry_backfill` (limpieza única de duplicados en todos los productos con auditoría, teléfono normalizado completo, etapas y estado del contacto alineados, textos viejos corregidos e índice único parcial `ResaleInquiry_opportunityId_key`: una oportunidad sigue a una sola interesada; ver DECISIONS D47–D48) y `20261223090000_resale_reply_kind` (columna opcional `ResaleSuggestedReply.kind`: Aceptar / Contraofertar / Rechazar, D55) y `20261224090000_resale_lost_status` (solo datos: productos cuya última pieza se perdió pasan de «Vendido» a «Perdido / dañado», D60) y `20261225090000_resale_product_create_key` (columna opcional `ResaleProduct.createKey` con único por negocio: un alta repetida no crea dos productos, D62). Los índices parciales están escritos a mano en el SQL: Prisma no los puede expresar. Es **aditiva**: crea 15 tablas y 20 enums, y agrega `RESALE` a `PlatformModule`. No toca datos existentes. Las relaciones inversas en `Organization` y `Lead` son solo de Prisma y no agregan columnas.

## Tablas

| Tabla | Para qué |
|---|---|
| `ResaleSettings` | Una por organización: `minProfitMxn` (null significa que no hay sugerencias), `reservationHours` (24), días de vigencia de la evidencia (14 para moda, 30 para lo estable), `ceilingFactors` opcional y, para la Fase 2, `catalogFeedToken` (único) y `catalogContactUrl` |
| `ResaleCounter` | Consecutivos por organización (`sku`, `sale`) |
| `ResaleProduct` | Producto: SKU, datos confirmados, estado físico, `quantityOnHand` y `quantityReserved`, `unitCost`, `extraCosts`, `minProfitMxn` opcional (ganancia mínima de esa pieza; vacía = la general), `status` y `deletedAt` (borrado suave) |
| `ResaleProductPhoto` | Fotos en bytes, ya normalizadas. La primera es la portada |
| `ResalePriceResearch` | Cada revisión de precio con su resultado: referencia de nueva, techo, sugeridos, confianza, banderas y vencimiento |
| `ResalePriceEvidence` | Fuentes que capturó la usuaria: tipo, nombre, URL, precio, envío, estado, si fue precio vendido y diferencias |
| `ResaleApprovedPrice` | Precio aprobado: publicado, piso y escalones (JSON). Guarda historial con `supersededAt`, además de `isManual`, `overrideReason` y `brokenRules` |
| `ResaleChannelListing` | Publicaciones (Marketplace y otras): `externalId`, `externalUrl`, `publishedPrice`, `status` y `needsManualUpdate` |
| `ResaleInquiry` | Interesados por producto (con `leadId` y `conversationId` opcionales para la Fase 2) |
| `ResaleOffer` | Ofertas del cliente, con `belowFloor` y estado (`ESCALADA` si quedan debajo del piso) |
| `ResaleReservation` | Apartados: cantidad, vencimiento, estado (`ACTIVO`, `VENCIDO`, `LIBERADO` o `CONVERTIDO`), `idempotencyKey` y `createdByType` (`USUARIO` o `AGENTE`) |
| `ResaleSale` / `ResaleSaleItem` | Ventas con folio, canal, pago (`PENDIENTE` hasta que la usuaria confirma), totales, costo y ganancia calculados. `ResaleSaleItem` guarda una copia del costo de ese momento |
| `ResaleMovement` | Bitácora de inventario: `ALTA`, `AJUSTE`, `APARTADO`, `LIBERACION`, `VENTA`, `CANCELACION_VENTA` y `MERMA` |
| `ResaleSuggestedReply` | Cada respuesta sugerida o del agente, con su resultado de validación (`LISTA` o `BLOQUEADA`), los motivos y quién la generó (`PLANTILLA`, `AGENTE` o `AGENTE_LLM`) |

## Restricciones agregadas a mano

Prisma no puede expresar estas restricciones, así que se agregaron al final del SQL de la migración:

```sql
CREATE UNIQUE INDEX "ResaleApprovedPrice_one_current_per_product" ... WHERE "supersededAt" IS NULL;
CREATE UNIQUE INDEX "ResaleChannelListing_org_channel_externalId" ... WHERE "externalId" IS NOT NULL;
ALTER TABLE "ResaleProduct" ADD CONSTRAINT "ResaleProduct_stock_check" CHECK (onHand >= 0 AND reserved >= 0 AND reserved <= onHand);
ALTER TABLE "ResaleReservation" ADD CONSTRAINT "ResaleReservation_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "ResaleSaleItem" ADD CONSTRAINT "ResaleSaleItem_quantity_check" CHECK ("quantity" > 0);
```

`ResaleSaleItem.productId` usa `ON DELETE CASCADE` porque los productos se borran de forma suave (`deletedAt`). Solo se eliminan de verdad cuando se borra la organización completa.

## Aislamiento entre organizaciones

Todas las tablas tienen `organizationId` y todas las consultas de servicio filtran por ese campo. La prueba `aislamiento: otra organización no ve ni vende el producto` lo verifica.

## Aplicar

TEST y producción corren `prisma migrate deploy` desde sus scripts de actualización. Para regenerar el SQL, compara contra `origin/main` con `prisma migrate diff --from-schema-datamodel <viejo> --to-schema-datamodel prisma/schema.prisma --script` y vuelve a pegar las restricciones de arriba. No uses `prisma format`, porque reformatea todo el esquema.
