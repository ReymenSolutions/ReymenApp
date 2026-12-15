# Handoff: cómo continuar

## Dónde está
- Rama: `claude/reventa-fase1`, que nace de `main` (c41290b).
- Migración: `20261217090000_resale_pilot`. Es aditiva.
- Código: `src/lib/resale/`, `src/actions/resale.ts`, `src/components/resale/`, `src/app/(portal)/portal/reventa/`, `src/app/api/resale/`, `src/app/api/v1/resale/`.
- Cambios mínimos en archivos compartidos:
  - `src/lib/modules.ts` (etiquetas y `ALL_MODULES`).
  - `src/components/portal/PortalSidebar.tsx` (entrada «Reventa»).
  - `src/lib/i18n.ts` (`resale`).
  - `src/lib/automation-tick.ts` (vencer apartados).
  - `src/proxy.ts` (deja pasar el feed con llave).

## Probar en local
```bash
service postgresql start
export DATABASE_URL=postgresql://postgres:password@localhost:5432/reymen_ops_test
npx prisma migrate deploy && npx prisma generate
npx vitest run src/lib/resale            # 50 pruebas (unitarias + integración con BD)
# e2e: levantar `npx next dev` con AUTH_SECRET y DATABASE_URL, luego
E2E_BASE_URL=http://localhost:3000 npx playwright test e2e/resale.spec.ts --trace off
```

## Probar en TEST (paso a paso)
1. Despliega la rama en TEST (el script de TEST corre `prisma migrate deploy`).
2. Admin → organización piloto → Módulos → activa **Reymen Reventa**.
3. Entra con un usuario OWNER → menú **Reventa** → Ajustes → ganancia mínima.
4. Agregar producto → foto → qué es → costo → precio (captura una fuente) → «Usar este precio».
5. Copia el texto para Marketplace y pega el enlace de la publicación.
6. Agrega un interesado → «Ofreció $…» debajo del piso → la respuesta no acepta y aparece una tarea.
7. «Ya se vendió» → «Guardar venta» → aparece la tarea «Marca vendida en Marketplace» y la ganancia en Inicio.
8. Aparta otra pieza con 1 hora → espera a que venza (el reloj corre cada 5 min) → vuelve a estar disponible.

## Contrato de la Fase 2 (n8n)
Todas las llamadas usan `?orgId=<id>` y la cabecera `X-Api-Key: <n8nWebhookSecret de la organización>`. La llave se captura en n8n, nunca en el chat.

- `GET /api/v1/resale/catalog` → `{ products: [{ id, sku, title, listPrice, allowedOffers, available, ... }] }`. Nunca trae costo ni piso.
- `POST /api/v1/resale/agent` con alguno de estos cuerpos:
  - `{ "action": "scan", "text": "<mensaje del cliente>" }` → `{ alerts: [...] }`
  - `{ "action": "reply", "productId"|"sku", "intent": "DISPONIBLE|PRECIO|OFERTA|APARTAR|NO_DISPONIBLE", "customerOffer"? }` → `{ send, escalate, taskId, alternatives }`
  - `{ "action": "validate", "productId"|"sku", "text": "<borrador del modelo>", "customerOffer"? }` → `{ ok, send, reasons, taskId }`
  - `{ "action": "reserve", "productId"|"sku", "externalMessageId", "contactName"? }` → `{ reservationId, expiresAt, duplicate }`
  - `{ "action": "product_shared", "productId"|"sku" }` → `{ productId, message, buttons: [{ id: "resale_describe:<productId>", title: "Generar descripción" }] }`. Se usa cuando se comparte un producto en el chat de WhatsApp. Sin precio aprobado, `buttons` viene vacío.
  - `{ "action": "describe", "buttonId": "resale_describe:<productId>" | "productId"|"sku", "variant"? }` → `{ text, source: "IA"|"PLANTILLA", buttons: [{ id, title: "Generar otra" }] }`. Es la misma descripción que da el botón de la app.
- Regla: si `send` viene en null, **no se envía nada**. Se pasa la conversación a la usuaria.
- Botones de WhatsApp: n8n manda `message` con `buttons` como botones de respuesta interactivos (título de 20 caracteres o menos). Cuando llega la respuesta del botón, llama a `describe` con su `id`.

## Cuidados
- No modificar loyalty ni workshop desde este módulo.
- No agregar IA que «decida» precios. El motor determinístico y el validador son la fuente de verdad.
- Si cambias plantillas de respuesta, corre `replies.test.ts` y `validator.test.ts`.
- Si cambias el esquema, regenera el SQL con `prisma migrate diff` y conserva las restricciones manuales (DATABASE.md).

## Evidencia en TEST para la aceptación final (cierre, 15-dic)

Todas solo leen. Se corren en el VPS después de `update.sh`.

```
sudo docker exec reymen-test-postgres psql -U reymen_test -d reymen_test -c 'SELECT indexname FROM pg_indexes WHERE tablename IN ($$ResaleInquiry$$,$$ResaleProduct$$,$$ResaleSale$$,$$ResaleReservation$$) AND indexdef ILIKE $$%UNIQUE%$$ ORDER BY 1;'
```
```
sudo docker exec reymen-test-postgres psql -U reymen_test -d reymen_test -c 'SELECT count(*) AS grupos_duplicados FROM (SELECT "productId", "contactPhoneKey" FROM "ResaleInquiry" WHERE "contactPhoneKey" IS NOT NULL GROUP BY 1,2 HAVING count(*)>1) x;' -c 'SELECT count(*) AS oportunidades_compartidas FROM (SELECT "opportunityId" FROM "ResaleInquiry" WHERE "opportunityId" IS NOT NULL GROUP BY 1 HAVING count(*)>1) x;'
```
IDs de los datos de la corrida (etiqueta en el nombre del producto, p. ej. «CIERRE»):
```
sudo docker exec reymen-test-postgres psql -U reymen_test -d reymen_test -c 'SELECT p.sku, p.id AS producto, p.status, p."quantityOnHand", i.id AS interesada, i."contactName", i.status AS estado_interesada, i."leadId" AS contacto, i."opportunityId" AS oportunidad FROM "ResaleProduct" p LEFT JOIN "ResaleInquiry" i ON i."productId" = p.id WHERE p.title ILIKE $$%CIERRE%$$ ORDER BY p.sku;' -c 'SELECT s.folio, s.status, s.total, s."grossProfit", s."inquiryId" FROM "ResaleSale" s JOIN "ResaleSaleItem" it ON it."saleId" = s.id JOIN "ResaleProduct" p ON p.id = it."productId" WHERE p.title ILIKE $$%CIERRE%$$ ORDER BY s."soldAt";'
```

## Simular un apartado vencido en TEST (ronda 13)

Solo cuando el servidor corre con `REYMEN_ENV=test`, la tarjeta de un apartado activo muestra el botón «Solo prueba: simular que se venció ya». El botón pone la hora de vencimiento en el pasado y corre el mismo proceso que el vencimiento automático: el apartado pasa a `VENCIDO`, la pieza se libera, la tarea se cierra y la interesada regresa a «ofreció». Queda en auditoría como `resale.reservation.simulated_expiry`. En producción el botón no aparece y la acción se rechaza («Solo disponible en el ambiente de prueba»).

## Causa de los espacios perdidos (D53/D62, pendiente de confirmar en TEST)

Esta consulta solo lee. En la columna `bytes`, `20` es un espacio normal y `e2808b` es un espacio de ancho cero. Cambia `R11` por la etiqueta de los datos viejos donde se vieron las palabras pegadas:

```
sudo docker exec reymen-test-postgres psql -U reymen_test -d reymen_test -c 'SELECT "contactName", encode(convert_to("contactName", $$UTF8$$), $$hex$$) AS bytes FROM "ResaleInquiry" WHERE "contactName" ILIKE $$%R11%$$ LIMIT 3;'
```
