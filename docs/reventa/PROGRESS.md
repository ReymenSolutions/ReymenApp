# Estado real (2026-12-11)

Estado: construido en la rama `claude/reventa-fase1` y probado en local. **No está en producción.** Se despliega primero a TEST.

## Funcionando (probado)

| Criterio (prompt) | Cómo se probó |
|---|---|
| 2. Sin precio aprobado no se ofrece | `validator.test.ts`, `replies.test.ts` y el apartado rechazado en `inventory.integration.test.ts` |
| 3. Coach rechaza $3,899 | `pricing.test.ts` e `inventory.integration.test.ts` |
| 4. Ningún precio fuera de la escalera | `validator.test.ts` y `agent.integration.test.ts` (texto libre bloqueado) |
| 5. Oferta debajo del piso se escala | `replies.test.ts` e integración (oferta `ESCALADA` y tarea) |
| 6. Venta simultánea de la última pieza → una sola | `inventory.integration.test.ts` (`Promise.allSettled`) |
| 7. Venta en mercado → tarea para Marketplace | `inventory.integration.test.ts` |
| 8. Apartado vencido libera y deja auditoría | `inventory.integration.test.ts` y el reloj `runAutomationTick` |
| 9. Captura de Marketplace no crea venta | No existe una ruta que cree ventas desde capturas (el OCR está pendiente) |
| 10. Pago sin confirmar no queda pagado | El estado por defecto es `PENDIENTE`; solo la usuaria marca «Ya me pagó» |
| 11. Venta en ≤ 3 toques | 2 toques; `e2e/resale.spec.ts` |
| 12. Resumen sin fórmulas | `summary.ts`, `reports.ts` y e2e («Ganancia de hoy») |
| 13. Precio no verificado se muestra como tal | UI 🟡 / «No encontré un precio seguro»; confirmación exigida en el backend |
| 14. Costo y piso nunca en mensajes | Validador, catálogo del agente, feed y texto de Marketplace (e2e) |
| 15. Historial y motivo de cambios de precio | Integración (`supersededAt` y `resale.price.change`) |
| 16. Aislamiento entre organizaciones | Integración (aislamiento) |

**Fase 2, backend (probado):**
- Catálogo del agente sin costo ni piso.
- `reply` y `validate`, que bloquea el texto libre con montos no permitidos o con el costo, y crea tarea.
- Apartado idempotente por `externalMessageId`.
- Antifraude (`scan`).
- Feed CSV para Meta, con la llave, «out of stock» al agotarse y neutralización de fórmulas.

**Generar descripción (probado):**
- Botón «Generar descripción del producto» en la ficha (sección Marketplace) y «Generar otra».
- Texto breve y llamativo con producto y precio publicado; nunca costo, piso ni escalones.
- Usa la IA de la plataforma (`runAiCall`) solo con los datos capturados. Su texto pasa por el validador; si la IA no está disponible o su texto no pasa, se usa una plantilla y la interfaz dice cuál se usó.
- WhatsApp (backend): `product_shared` ofrece el botón «Generar descripción» y `describe` devuelve el texto. Se activa cuando se conecte el número (ver Bloqueado).

**Interfaz:** todos los emojis se cambiaron por íconos de lucide-react. Nueva pestaña «Cómo usar» (`?v=ayuda`) con la guía completa del módulo en 11 temas.

**Fase 3 (probado):**
- Reporte de 30 días: canal, rotación, detenidos, top, recompra y qué anunciar (reglas fijas).
- Métricas del piloto: productos por semana, % con precio verificado, mensajes bloqueados y revisiones de precio.

**Pruebas:** `npx vitest run src/lib/resale` da 56/56. `e2e/resale.spec.ts` da 1/1 en un iPhone 13 emulado. Typecheck y lint de los archivos nuevos están limpios.

## Parcial

- **1. Alta en menos de 60 s:** el flujo tiene 3 pasos. Falta medirlo con la usuaria real (Fase 0).
- **Investigación de precio:** es asistida, con fuentes que captura la usuaria. No busca precios por sí sola, y es a propósito: no hay scraping.
- **Fase 2, agente:** el contrato HTTP está listo y probado, pero **ningún canal está conectado**. Falta el flujo de n8n que reciba los mensajes de WhatsApp, Instagram o Messenger y llame a `/api/v1/resale/agent`.
- **Fase 2, catálogo Meta:** el feed funciona. Falta que alguien lo dé de alta en Commerce Manager (es un paso manual del dueño).

## Pendiente

- Identificar el producto por foto con IA (la pasarela de IA no acepta imágenes) y dictar el costo por voz.
- OCR de capturas de Marketplace, siempre con confirmación humana.
- Plantillas por categoría (Fase 3).
- Capturar la hora real de la venta, para medir el «registro el mismo día».
- Anticipo para apartados (decisión pendiente de la spec §13).

## Bloqueado

- **Messenger, Instagram y WhatsApp oficiales:** necesitan una app de Meta con permisos aprobados, una Página e Instagram profesional vinculados, y un número dedicado. Todavía no existen.
- **Publicaciones programadas y Ads (Fase 3):** necesitan una app de Meta con permisos de anuncios y presupuesto. La spec §7.5 indica no activarlos en el piloto.
- **Organización piloto:** no está definida. Hay que activar el módulo `RESALE` en TEST para la organización que elija Reynol.
