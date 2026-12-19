# Reymen Reventa — Spec técnica de conexión Marketplace/Meta y precios verificados

**Fecha:** 10 de diciembre de 2026  
**Estado:** Propuesta técnica para piloto. No aprobada para desarrollo todavía.  
**Piloto:** Hermana de Reynol; reventa de productos variados por Facebook Marketplace y mercado físico.  
**Objetivo:** Registrar productos, conversaciones, apartados y ventas en Reymen App; atender mensajes con IA en canales oficiales de Meta; impedir que el agente invente precios, disponibilidad o características.

---

## 1. Decisión de arquitectura

Reymen será la **fuente de verdad** de inventario, precios aprobados, apartados y ventas.

No se construirá una automatización que inicie sesión en el perfil personal de Facebook, lea su bandeja de Marketplace o publique en su nombre mediante navegador, extensión o scraping. Meta no ofrece una API pública para publicaciones o mensajes de Marketplace de un perfil personal. Esa ruta sería frágil y pondría en riesgo la cuenta.

La conexión será híbrida:

| Canal | Entrada a Reymen | Respuesta del agente | Actualización de inventario |
|---|---|---|---|
| Facebook Marketplace, perfil personal | Captura asistida: enlace, captura, texto pegado, voz y botones rápidos | Sugerida para copiar; no autónoma | Manual mediante enlace directo y recordatorio |
| Página de Facebook / Messenger | Webhook oficial de Messenger Platform | Autónoma dentro de reglas de Meta | Catálogo de Meta y estado interno |
| Instagram profesional | Webhook oficial de mensajería | Autónoma dentro de reglas de Meta | Catálogo de Meta y estado interno |
| WhatsApp Business Platform | Webhook oficial | Autónoma dentro de ventana y plantillas aplicables | Estado interno; catálogo si se habilita |
| Mercado físico | QR, búsqueda o botón “Vendido” | No aplica | Inmediata y transaccional |
| Web/catálogo Reymen, fase posterior | API interna | Autónoma o asistida | Inmediata |

### Principio no negociable

La IA puede redactar, clasificar y proponer. **No es fuente de verdad para precios, stock, autenticidad, estado del producto ni pagos.** Esos datos salen de la base de datos y de reglas determinísticas.

---

## 2. Alcance del piloto

### Incluido

1. Alta rápida de producto por foto, voz y campos mínimos.
2. Identificación asistida de marca, modelo y variante.
3. Investigación de precios con fuentes, fecha y nivel de confianza.
4. Precio publicado y precio piso aprobados por una persona.
5. Generación de título y descripción para Marketplace, Página e Instagram.
6. Vinculación manual de publicaciones de Marketplace mediante URL.
7. Registro asistido de interesados, ofertas, apartados y ventas de Marketplace.
8. Bandeja oficial para Página/Instagram/WhatsApp cuando se conecten.
9. Agente de ventas con herramientas de solo lectura sobre inventario y precios aprobados.
10. Apartados con vencimiento y prevención de doble venta.
11. Venta en mercado físico por QR o búsqueda.
12. Reporte simple: invertido, vendido, ganancia, productos detenidos y ventas por canal.
13. Auditoría de precios, cambios de estado y mensajes bloqueados.

### Fuera del piloto

- Publicación automática en Marketplace personal.
- Lectura automática de la bandeja personal de Marketplace.
- Bots de navegador, extensiones que simulen clics o uso de credenciales de Facebook.
- Ads automáticos.
- Facturación CFDI.
- Pagos dentro de Reymen.
- Garantía de autenticidad de marcas.
- Precios automáticos sin aprobación humana.
- Negociación por debajo del piso sin autorización.

---

## 3. Relación con Reymen Retail

Se reutiliza el núcleo conceptual de Retail: organización multi-tenant, inventario, movimientos, apartados, ventas transaccionales, CRM y agente. No se copia el alcance de Grupo Carvallo.

### Reutilizar o adaptar

- `OrganizationModule` y guardas por módulo.
- Patrón de venta transaccional e idempotencia.
- CRM para clientes/leads.
- Agente WhatsApp existente, si ya está operativo en el repo al momento de implementar.
- Movimientos y auditoría.
- Diseño del portal existente.

### No incluir inicialmente

- Sucursales múltiples complejas.
- Mayoreo y pallets.
- Control de personal.
- Lealtad.
- Promociones semanales complejas.
- Bodega y traslados.
- Meta Ads.

### Decisión pendiente de implementación

Antes de codificar, verificar el estado actual del repo ReymenApp. La referencia conocida del 23 de noviembre de 2026 era Next.js 15, Prisma, PostgreSQL y Tailwind, sin módulo `RETAIL` todavía. No asumir que esa foto sigue vigente.

Opciones:

1. **Modo `RETAIL` con perfil de negocio `RESALE`**: preferida si Retail ya existe o se construirá para Grupo Carvallo.
2. **Módulo `RESALE` separado**: solo si Retail no existe y el piloto necesita salir antes sin bloquearse con Grupo Carvallo.

La lógica de precios, canales y conversaciones debe vivir en servicios compartidos para no duplicarla entre Retail y Reventa.

---

## 4. Flujo principal

### 4.1 Alta de producto

1. La usuaria toma una o varias fotos.
2. Dicta o escribe: costo, cantidad, estado y cualquier dato conocido.
3. La IA propone marca, modelo, variante, categoría y atributos visibles.
4. Reymen muestra una ficha editable con nivel de confianza por campo.
5. La usuaria confirma o corrige.
6. Se genera SKU interno y QR opcional.
7. El producto queda en `BORRADOR` hasta tener costo y precio aprobado.

Meta de usabilidad: alta básica en menos de 60 segundos. Si falta información, el producto puede guardarse como borrador, pero no publicarse ni ofrecerse por el agente.

### 4.2 Investigación y aprobación de precio

1. Reymen identifica el producto exacto.
2. Busca precio nuevo vigente y comparables.
3. Guarda cada fuente con URL, fecha de consulta, precio, condición y variante.
4. El motor de reglas calcula rango sugerido, precio publicado sugerido y piso sugerido.
5. La usuaria aprueba o ajusta.
6. Solo entonces el producto pasa a `DISPONIBLE` y puede publicarse.

### 4.3 Publicación en Marketplace

1. Reymen genera título, descripción, precio y orden de fotos.
2. La usuaria publica manualmente en Marketplace.
3. Comparte o pega la URL en Reymen.
4. Reymen extrae el identificador si el formato lo permite y vincula la publicación.
5. Si no puede extraerlo, guarda la URL completa y pide confirmación visual del producto.

### 4.4 Conversación de Marketplace

La usuaria puede registrar el avance de cuatro formas:

- Botón rápido desde la ficha: `Interesado`, `Ofertó`, `Apartado`, `Vendido`, `No compró`.
- Captura de pantalla compartida a Reymen.
- Texto pegado.
- Nota de voz.

La IA extrae producto, oferta, horario o intención y prepara un borrador de registro. La usuaria confirma antes de crear apartado o venta.

Reymen también puede generar una respuesta sugerida para copiar a Messenger. Esa respuesta pasa por el mismo validador de precios que el agente oficial.

### 4.5 Conversación oficial Meta

1. Meta envía webhook a Reymen.
2. Reymen valida firma, deduplica el evento y crea o actualiza conversación y lead.
3. El agente consulta producto, disponibilidad y precios aprobados mediante herramientas internas.
4. El backend construye el contexto permitido.
5. El modelo redacta la respuesta.
6. El validador revisa cantidades, disponibilidad y promesas.
7. Si pasa, se envía por la API oficial. Si no pasa, se bloquea y se escala a la usuaria.

### 4.6 Apartado

1. El agente o la usuaria propone apartado.
2. Reymen bloquea inventario de forma transaccional.
3. Se define vencimiento, por ejemplo 2 horas para entrega el mismo día o 24 horas según regla configurable.
4. Al vencer sin venta, libera inventario y registra movimiento.
5. Un producto apartado no puede venderse a otra persona sin liberación explícita.

### 4.7 Venta

1. Se confirma producto, precio final, canal, método de pago y entrega.
2. La venta se crea en una transacción.
3. Se descuenta inventario y se registra movimiento.
4. Se calcula ganancia con costo y gastos registrados.
5. Se marcan agotados los canales sincronizables.
6. Para Marketplace se crea tarea: “Marcar publicación como vendida”, con enlace directo.

Una captura de transferencia no confirma pago. La venta solo se marca pagada cuando la usuaria confirma haber verificado el dinero o recibido efectivo.

---

## 5. Modelo de datos propuesto

Convenciones: montos `Decimal(12,2)`, moneda MXN, fechas en UTC y presentación en `America/Monterrey`, borrado lógico donde aplique, todas las tablas con `organizationId`.

### 5.1 `ResaleProduct`

| Campo | Notas |
|---|---|
| `id`, `organizationId` | Multi-tenant |
| `sku` | Único por organización |
| `title` | Nombre confirmado |
| `brand`, `model`, `variant` | Separados; no mezclar en un solo texto |
| `category` | Categoría interna |
| `condition` | `NUEVO_CON_ETIQUETA`, `NUEVO_SIN_ETIQUETA`, `USADO_EXCELENTE`, `USADO_BUENO`, `CON_DEFECTO`, `DESCONOCIDO` |
| `description` | Solo hechos confirmados |
| `defects` | Defectos visibles o declarados |
| `accessories` | Incluidos confirmados |
| `authenticityStatus` | `NO_VERIFICADA`, `DECLARADA_POR_PROVEEDOR`, `VERIFICADA`, `NO_APLICA` |
| `quantityOnHand` | Existencia física |
| `quantityReserved` | Calculada o controlada transaccionalmente |
| `unitCost` | Costo unitario confirmado |
| `extraCosts` | Transporte, empaque u otros gastos asignables |
| `status` | `BORRADOR`, `PRECIO_PENDIENTE`, `DISPONIBLE`, `APARTADO`, `AGOTADO`, `PAUSADO`, `MERMA` |
| `locationLabel` | Mercado, casa u otra ubicación simple |
| `createdById`, `createdAt`, `updatedAt` | Auditoría |

Para piezas únicas puede usarse cantidad 1. Si después se requiere trazabilidad por pieza, crear `ResaleUnit` sin cambiar el flujo de la usuaria.

### 5.2 `ResaleProductPhoto`

`productId`, `url`, `sortOrder`, `isCover`, `source` (`USUARIO`, `PROVEEDOR`, `GENERADA`), `createdAt`.

Las fotos generadas o editadas deben marcarse internamente y no deben alterar color, estado o defectos del producto real.

### 5.3 `PriceResearch`

| Campo | Notas |
|---|---|
| `productId` | Producto investigado |
| `status` | `PENDIENTE`, `COMPLETA`, `INSUFICIENTE`, `VENCIDA`, `RECHAZADA` |
| `identifiedVariant` | Variante usada para comparar |
| `identificationConfidence` | 0 a 1 |
| `newPriceReference` | Precio nuevo verificado, si existe |
| `marketCeiling` | Techo calculado |
| `suggestedListPrice` | Sugerencia del motor |
| `suggestedFloorPrice` | Sugerencia del motor |
| `confidence` | `ALTA`, `MEDIA`, `BAJA`, `INSUFICIENTE` |
| `researchedAt`, `expiresAt` | Vigencia |
| `summary` | Explicación breve y auditable |

### 5.4 `PriceEvidence`

| Campo | Notas |
|---|---|
| `researchId` | Investigación |
| `sourceType` | `TIENDA_OFICIAL`, `RETAIL`, `MARKETPLACE_VENDIDO`, `MARKETPLACE_PUBLICADO`, `PROVEEDOR`, `USUARIO` |
| `sourceName`, `sourceUrl` | Fuente verificable |
| `observedPrice` | Precio observado |
| `shippingCost` | Si aplica |
| `condition`, `variant` | Deben coincidir o marcar diferencia |
| `observedAt` | Fecha y hora |
| `isSoldPrice` | Distingue vendido de publicado |
| `notes` | Diferencias relevantes |

### 5.5 `ApprovedPrice`

| Campo | Notas |
|---|---|
| `productId` | Producto |
| `listPrice` | Precio publicado aprobado |
| `floorPrice` | Mínimo absoluto aprobado |
| `negotiationSteps` | JSON con concesiones permitidas |
| `validFrom`, `validUntil` | Vigencia |
| `approvedById`, `approvedAt` | Quién aprobó |
| `researchId` | Evidencia que respalda el precio |
| `overrideReason` | Obligatorio si se rompe una regla |

Solo puede existir un precio aprobado vigente por producto. Cambiar precio crea una versión nueva; no sobrescribe el historial.

### 5.6 `ChannelListing`

| Campo | Notas |
|---|---|
| `productId` | Producto |
| `channel` | `FACEBOOK_MARKETPLACE`, `FACEBOOK_PAGE`, `INSTAGRAM`, `WHATSAPP`, `MERCADO_FISICO`, `WEB` |
| `externalId` | ID externo si existe |
| `externalUrl` | URL de publicación |
| `publishedPrice` | Precio realmente publicado |
| `status` | `BORRADOR`, `ACTIVA`, `PAUSADA`, `APARTADA`, `VENDIDA`, `ELIMINADA`, `DESCONOCIDA` |
| `syncMode` | `MANUAL`, `ASISTIDA`, `API` |
| `lastCheckedAt` | Última confirmación |
| `needsManualUpdate` | Tarea pendiente para la usuaria |

Índice único parcial por organización, canal y `externalId` cuando exista.

### 5.7 `Conversation` y `ConversationMessage`

Reutilizar CRM si ya existe una bandeja. Si no, crear modelos genéricos de mensajería.

`Conversation`: `organizationId`, `channel`, `externalThreadId`, `leadId`, `productId`, `status`, `assignedUserId`, `lastMessageAt`, `humanTakeoverAt`.

`ConversationMessage`: `conversationId`, `externalMessageId`, `direction`, `senderType` (`CLIENTE`, `AGENTE_IA`, `USUARIO`, `SISTEMA`), `body`, `attachments`, `sentAt`, `deliveryStatus`, `validationStatus`.

Para Marketplace asistido, `externalThreadId` puede ser nulo. La conversación se crea desde captura, texto o registro manual y se marca `source = MARKETPLACE_ASISTIDA`.

### 5.8 `Offer` y `Reservation`

`Offer`: `conversationId`, `productId`, `amount`, `status` (`RECIBIDA`, `ACEPTADA`, `RECHAZADA`, `EXPIRADA`), `source`, `createdAt`.

`Reservation`: `productId`, `conversationId`, `leadId`, `quantity`, `agreedPrice`, `expiresAt`, `status`, `createdByType`, `createdById`.

### 5.9 `ResaleSale` y `ResaleSaleItem`

`ResaleSale`: `folio`, `channel`, `leadId`, `sellerUserId`, `paymentMethod`, `paymentStatus`, `deliveryStatus`, `subtotal`, `total`, `costTotal`, `grossProfit`, `soldAt`, `status`.

`ResaleSaleItem`: `saleId`, `productId`, `quantity`, `unitPrice`, `unitCost`, `extraCosts`, `lineProfit`.

La venta debe ser idempotente mediante `idempotencyKey` para evitar duplicados por doble toque o reintento de red.

### 5.10 `AuditLog`

Registrar actor, acción, entidad, valores anteriores, valores nuevos, motivo y fecha. Obligatorio en precios, overrides, apartados, ventas, cancelaciones y mensajes bloqueados.


---

## 6. Motor de precios verificados

### 6.1 Separación de responsabilidades

1. **Identificador:** propone marca, modelo y variante desde fotos y texto.
2. **Investigador:** reúne evidencia con fuentes y fechas.
3. **Motor de reglas:** calcula techo, rango y alertas con fórmulas determinísticas.
4. **Aprobación humana:** confirma precio publicado y piso.
5. **Agente:** solo comunica precios aprobados.

Ningún prompt puede saltarse el motor de reglas.

### 6.2 Evidencia mínima

Para confianza alta:

- Variante identificada con confianza igual o mayor a 0.90.
- Al menos una referencia de precio nuevo de tienda oficial o retail reconocido, o dos comparables vendidos equivalentes.
- Estado y accesorios comparables.
- Evidencia con menos de 14 días para productos de moda/marca y menos de 30 días para productos estables. Estos plazos son configurables por categoría.

Si no se cumple, el estado será `PRECIO NO VERIFICADO`. La usuaria podrá capturar un precio manual, pero quedará marcado como manual y requerirá confirmación explícita.

### 6.3 Cálculo

Definiciones:

- `costoTotalUnitario = costo + gastos asignables`
- `precioNuevoVerificado`: menor precio nuevo comparable disponible, incluyendo envío cuando sea necesario para comparar.
- `techoMercado`: máximo razonable según estado y comparables.
- `pisoRentable = costoTotalUnitario + gananciaMinima`
- `precioPublicadoSugerido`: dentro del rango de mercado, con espacio de negociación si la categoría lo permite.
- `precioPisoSugerido`: nunca menor al piso rentable ni mayor al precio publicado.

Factores iniciales de techo según estado, configurables y sujetos a validación con datos reales:

| Estado | Techo inicial frente a precio nuevo comparable |
|---|---:|
| Nuevo con etiqueta | 90% |
| Nuevo sin etiqueta | 85% |
| Usado excelente | 70% |
| Usado bueno | 55% |
| Con defecto | Según defecto; requiere revisión humana |

Estos porcentajes no sustituyen comparables vendidos. Si hay comparables confiables, el techo se calcula desde ellos y se usa el menor valor razonable entre techo por estado y rango vendido.

### 6.4 Reglas duras

- `precioPublicadoSugerido <= techoMercado`.
- `precioPublicadoSugerido <= precioNuevoVerificado`, salvo escasez documentada y override humano.
- `precioPisoSugerido >= pisoRentable`.
- `precioPisoSugerido <= precioPublicadoSugerido`.
- Si `pisoRentable > techoMercado`, marcar `MARGEN_INSUFICIENTE`. No inflar el precio para forzar ganancia.
- Si la variante no está clara, no generar precio automático.
- Si las fuentes equivalentes varían más de 20% sin explicación, bajar confianza y pedir revisión.
- No mezclar precios de mayoreo, outlet, preventa, réplicas o productos con accesorios distintos sin marcarlo.
- No usar precio tachado como precio nuevo si existe un precio de venta vigente menor.

### 6.5 Ejemplo obligatorio de aceptación: Coach Nolita 19

Datos del caso:

- Costo: $2,750 MXN.
- Precio nuevo de referencia informado por Reynol: aproximadamente $3,200 MXN.
- Sugerencia anterior inválida: $3,800–$3,899 MXN.

Resultado esperado:

- El sistema rechaza $3,899 por superar el precio nuevo comparable.
- Sugiere un precio publicado no mayor al techo calculado.
- Con la referencia actual, una salida razonable de piloto es publicar en $2,999 y piso de $2,899, sujeto a confirmar variante, estado y accesorios.
- Muestra ganancia estimada de $249 al precio publicado y $149 al piso, antes de gastos adicionales.
- Advierte: “Margen delgado: compraste cerca del precio de nueva”.

### 6.6 Negociación

La escalera de negociación se guarda en backend. Ejemplo:

- Precio publicado: $2,999.
- Primera concesión permitida: $2,949.
- Piso absoluto: $2,899.

El agente no calcula descuentos libres. Solo puede ofrecer valores de la escalera vigente. Toda oferta del cliente debajo del piso se escala a la usuaria con resumen y recomendación, pero no se acepta automáticamente.

### 6.7 Validador de salida del agente

Antes de enviar o mostrar una respuesta sugerida:

1. Extraer todas las cantidades monetarias del texto.
2. Compararlas contra precios aprobados, oferta del cliente y valores permitidos de la escalera.
3. Verificar que disponibilidad coincida con inventario.
4. Bloquear promesas no autorizadas: autenticidad garantizada, envío gratis, entrega inmediata, apartado sin vencimiento o pago confirmado.
5. Si falla, no enviar. Guardar borrador, motivo y escalar.

El validador debe funcionar aunque el modelo ignore sus instrucciones.

---

## 7. Integraciones Meta

### 7.1 Marketplace personal: captura asistida

Funciones requeridas:

- Compartir URL de publicación a Reymen.
- Pegar URL desde portapapeles con detección asistida.
- Compartir captura de conversación.
- OCR y extracción estructurada con confirmación humana.
- Botones rápidos de estado.
- Generador de respuesta para copiar.
- Enlace profundo a la publicación para editar o marcar vendida.
- Recordatorios de publicaciones activas con producto agotado o apartado.

No se almacenarán contraseñas de Facebook. No se automatizará el navegador de la usuaria.

### 7.2 Messenger e Instagram

Requisitos:

- Página de Facebook e Instagram profesional vinculados.
- App de Meta con permisos de mensajería aprobados según corresponda.
- Webhook HTTPS con verificación de firma.
- Deduplicación por `externalMessageId`.
- Respeto de ventana de mensajería vigente y reglas de Meta.
- Traspaso a humano visible en la bandeja.
- Registro de consentimiento y origen de la conversación cuando aplique.

### 7.3 WhatsApp Business Platform

Requisitos:

- Número dedicado para el negocio, preferentemente no el personal si se va a escalar.
- Webhook oficial y plantillas aprobadas para mensajes fuera de ventana.
- Control de costos por mensaje y categoría.
- Botón de traspaso a humano.
- No enviar promociones a contactos sin consentimiento.

### 7.4 Catálogo Meta

Reymen generará un feed o usará la API de catálogo para Página, Instagram y anuncios futuros.

Campos mínimos: SKU, título, descripción, precio aprobado, disponibilidad, condición, marca, imagen y URL de producto o destino de conversación.

Cuando el inventario llegue a cero, el catálogo debe marcarse `out of stock` en la siguiente sincronización inmediata o programada de alta frecuencia. Marketplace personal no se actualiza por esta vía.

### 7.5 Ads, fase posterior

No activar en el piloto inicial. Antes de pautar:

- Inventario y precios deben estar actualizados.
- Debe existir margen suficiente después del costo por contacto.
- Se anunciarán categorías o productos con existencia repetible, no piezas únicas a punto de agotarse.
- Cada campaña tendrá presupuesto máximo, fecha de apagado y regla de pausa por agotado.
- La atribución se medirá por conversación, apartado y venta registrada, no solo por clics.

---

## 8. Diseño de experiencia para una usuaria con poca experiencia tecnológica

### 8.1 Principios

1. **Una acción principal por pantalla.**
2. **Botones grandes y texto simple.** Nada de términos como SKU, CRM, conversión o margen bruto en la vista principal.
3. **La app hace las cuentas.** Ella solo captura costo y confirma precio; Reymen calcula ganancia.
4. **Foto y voz antes que formularios.**
5. **Confirmaciones visuales:** foto del producto, precio grande y botones “Sí” / “Corregir”.
6. **Semáforo de precio:** verde, amarillo y rojo, siempre acompañado de texto, nunca solo color.
7. **Sin castigo por equivocarse:** deshacer venta, corregir precio y volver atrás.
8. **Pocas opciones visibles:** lo avanzado queda detrás de “Ver más”.
9. **Lenguaje de su trabajo:** “¿Cuánto te costó?”, “¿En cuánto lo quieres vender?”, “Ya se vendió”, “Me lo apartaron”.
10. **Diseño móvil primero.** Debe funcionar con una mano en el mercado.

### 8.2 Navegación principal

Barra inferior con máximo cinco accesos:

- **Inicio**
- **Productos**
- **Agregar** — botón central grande con cámara
- **Mensajes**
- **Ventas**

Configuración, reportes avanzados y datos técnicos quedan fuera de la barra principal.

### 8.3 Pantalla Inicio

Debe responder en cinco segundos:

- “Hoy vendiste $X”.
- “Ganancia de hoy: $Y”.
- “Tienes N productos disponibles”.
- Alertas accionables: “Marca vendida esta publicación”, “Un apartado vence pronto”, “Falta confirmar un precio”.

Acciones grandes:

- `Agregar producto`
- `Registrar venta`
- `Ver mensajes`

No mostrar gráficas complejas en el inicio.

### 8.4 Agregar producto en 4 pasos

**Paso 1: Foto**  
Botón grande `Tomar foto` y opción `Elegir de galería`.

**Paso 2: Costo**  
Pregunta: “¿Cuánto te costó?” Teclado numérico grande. Opción de dictar: “Me costó doscientos pesos, tengo tres”.

**Paso 3: Confirmar producto**  
Reymen muestra foto y texto simple: “Parece una bolsa Coach Nolita 19”. Botones: `Sí, es eso` y `Corregir`.

**Paso 4: Precio**  
Reymen muestra:

- “Nueva cuesta aprox. $3,200”.
- “Te conviene publicarla en $2,999”.
- “Si la vendes en eso, ganas $249”.
- “No la bajes de $2,899”.

Botones: `Usar este precio`, `Cambiar precio`, `Guardar para después`.

Si el precio no está verificado, decirlo claramente: “No encontré un precio seguro. ¿En cuánto la quieres vender?” No disfrazar una estimación como dato confirmado.

### 8.5 Lista de productos

Cada tarjeta muestra:

- Foto grande.
- Nombre corto.
- Precio de venta.
- Estado con texto: `Disponible`, `Apartado`, `Vendido`.
- Canal: `Marketplace`, `Mercado`, `Facebook`, `WhatsApp`.
- Botón principal según estado: `Registrar venta`, `Liberar apartado`, `Ver publicación`.

Filtros simples: `Todos`, `Disponibles`, `Apartados`, `Vendidos`.

### 8.6 Registrar venta

Flujo máximo de tres toques después de elegir producto:

1. Tocar `Ya se vendió`.
2. Confirmar precio final, precargado con precio publicado o acordado.
3. Elegir dónde se vendió y cómo pagaron.

Al guardar, mostrar celebración sobria y resumen:

“Venta guardada. Ganaste $249. Recuerda marcarla vendida en Marketplace.”

Botón directo: `Abrir Marketplace`. Botón secundario: `Deshacer`.

### 8.7 Mensajes

La bandeja separa:

- `Necesitan tu respuesta`
- `La IA ya respondió`
- `Apartados`

Cada conversación muestra foto del producto, nombre del interesado, último mensaje y estado. Acciones rápidas:

- `Apartar`
- `Registrar venta`
- `Responder yo`
- `No compró`

Cuando la IA no sepa algo, no inventará. Dirá que lo confirma y dejará la conversación en `Necesitan tu respuesta`.

### 8.8 Resumen sin fórmulas

Vista simple por día, semana y mes:

- “Vendiste: $X”
- “Te costó la mercancía vendida: $Y”
- “Ganaste: $Z”
- “Producto que más ganancia dejó”
- “Productos que llevan mucho tiempo sin venderse”

Los detalles contables quedan en una vista secundaria para Reynol.

### 8.9 Accesibilidad y uso en mercado

- Texto mínimo legible y botones de al menos 48 px de alto.
- Contraste alto para uso con luz exterior.
- No depender solo de color.
- Confirmación antes de vender, liberar apartado o bajar precio.
- Modo de carga rápida con mala señal: guardar localmente y sincronizar después, marcando claramente “Pendiente de guardar”.
- No perder foto ni datos si se cierra la app durante el alta.

---

## 9. Seguridad, privacidad y control

- Roles: propietaria, ayudante y administrador Reymen.
- La usuaria solo ve su organización.
- Costo y ganancia nunca se envían al cliente ni se incluyen en descripciones.
- No guardar contraseñas de Facebook, Instagram o WhatsApp.
- Tokens de Meta cifrados y fuera del cliente.
- Webhooks con firma verificada e idempotencia.
- Capturas de conversaciones con acceso restringido y retención configurable.
- No pedir ni guardar códigos de verificación de clientes.
- Alertas antifraude: pago con captura, sobrepago, presión por salir de la plataforma, enlaces sospechosos y solicitud de códigos.
- Toda acción de la IA queda registrada con producto, precio usado y resultado de validación.

---

## 10. Fases de implementación

### Fase 0 — Validación operativa, antes de codificar fuerte

Duración sugerida: 1 semana.

- Contar productos activos, mensajes por día y ventas por canal.
- Registrar tiempo actual para publicar y responder.
- Probar alta por foto y precio con 10 productos reales.
- Confirmar si usará Página/Instagram/WhatsApp de negocio o solo Marketplace y mercado.
- Definir ganancia mínima y reglas de apartado.

### Fase 1 — Piloto mínimo

- Alta por foto, costo y cantidad.
- Investigación de precio asistida con fuentes.
- Precio publicado y piso aprobados.
- Lista de productos y estados.
- Vinculación manual de Marketplace.
- Registro de apartado y venta.
- Resumen simple.
- Respuestas sugeridas para copiar.

### Fase 2 — Agente en canales oficiales

- Página/Instagram/WhatsApp conectados por webhook.
- Bandeja unificada.
- Agente con inventario y precios aprobados.
- Validador de salida.
- Apartados desde conversación.
- Catálogo Meta sincronizado.

### Fase 3 — Crecimiento

- Publicaciones programadas en Página/Instagram.
- Recomendación de productos para anunciar.
- Ads con reglas de pausa y presupuesto.
- Reportes de rotación y compras recomendadas.
- Plantillas por categoría.

---

## 11. Criterios de aceptación

1. Alta básica de producto en menos de 60 segundos en prueba con la usuaria.
2. Ningún producto sin precio aprobado puede ser ofrecido por el agente.
3. El caso Coach Nolita 19 rechaza $3,899 si la referencia nueva comparable es $3,200.
4. El agente nunca envía un precio fuera de la escalera aprobada.
5. Una oferta debajo del piso escala a humano.
6. Dos intentos simultáneos de vender la última pieza producen una sola venta.
7. Al vender en mercado, el producto deja de ofrecerse en canales oficiales y se crea tarea para Marketplace.
8. Al vencer un apartado, el inventario se libera y queda auditoría.
9. Una captura de Marketplace no crea venta sin confirmación humana.
10. Una captura de pago no marca la venta como pagada sin confirmación humana.
11. La usuaria puede registrar una venta en tres toques después de elegir el producto.
12. El resumen muestra ganancia sin que la usuaria capture fórmulas.
13. Si no hay precio verificado, la interfaz lo dice y no presenta una estimación como hecho.
14. Costo y piso nunca aparecen en mensajes al cliente.
15. Toda corrección de precio conserva historial y motivo.

---

## 12. Métricas del piloto de 30 días

- Productos registrados por semana.
- Tiempo promedio de alta.
- Porcentaje de productos con precio verificado.
- Mensajes por día y tiempo de primera respuesta.
- Conversaciones que terminan en apartado o venta.
- Ventas y ganancia por canal.
- Productos detenidos más de 14 y 30 días.
- Ventas duplicadas: meta cero.
- Mensajes bloqueados por precio no autorizado.
- Porcentaje de ventas registradas el mismo día.
- Uso real de la app sin ayuda de Reynol.

Criterio para seguir: la usuaria registra productos y ventas por sí misma, responde más rápido y no aparecen precios inventados. Si no usa la app, el problema es de experiencia o hábito, no de agregar más funciones.

---

## 13. Decisiones pendientes

1. ¿Venderá también desde Página de Facebook e Instagram, o el piloto será solo Marketplace y mercado?
2. ¿Usará un número de WhatsApp dedicado para ventas?
3. ¿Cuánto tiempo se aparta sin anticipo?
4. ¿Se pedirá anticipo para apartar productos de cierto valor?
5. ¿Cuál es la ganancia mínima aceptable por producto o categoría?
6. ¿Quién aprueba precios cuando la investigación no sea confiable: ella o Reynol?
7. ¿Entrega a domicilio, puntos medios o solo recolección/mercado?
8. ¿Qué métodos de pago aceptará?
9. ¿Los productos suelen ser piezas únicas o varias unidades del mismo artículo?
10. ¿Se imprimirá QR para cada producto o solo para productos de mayor valor?

---

## 14. Resumen para desarrollo

Construir primero una experiencia móvil extremadamente simple sobre un núcleo estricto de datos. Marketplace se integra por captura asistida porque no hay API oficial para el perfil personal. Página, Instagram y WhatsApp se integran por APIs oficiales. El agente conversa, pero el backend manda: inventario, precios aprobados, escalera de negociación y validador de salida son determinísticos y auditables.
