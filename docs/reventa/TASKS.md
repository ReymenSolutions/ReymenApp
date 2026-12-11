# Pendientes

## Antes del piloto (Fase 0)
- [ ] Reynol elige la organización piloto y activa `RESALE` en TEST (Admin → organización → Módulos).
- [ ] Confirmar la ganancia mínima por pieza (las pruebas usan $149) y las horas de apartado.
- [ ] Confirmar la resolución del caso Coach (DECISIONS D3).
- [ ] Responder las decisiones pendientes de la spec §13: canales, número de WhatsApp, anticipo, métodos de pago, entregas y QR.
- [ ] Probar con 10 productos reales y medir que el alta tome menos de 60 s.

## Fase 1, mejoras
- [ ] Dictar el costo por voz (Web Speech API, con confirmación).
- [ ] Identificar el producto por foto cuando la pasarela de IA acepte imágenes (proponer, nunca confirmar solo).
- [ ] OCR de capturas de Marketplace (conversación y precio), siempre con confirmación.
- [ ] Capturar la hora real de la venta (`soldAt`) para medir el registro del mismo día.
- [ ] Imprimir un QR por producto (si se decide en §13).

## Fase 2, canales oficiales
- [ ] App de Meta con permisos de mensajería; Página e Instagram profesional vinculados.
- [ ] Número de WhatsApp dedicado (Twilio o Cloud API) y plantillas aprobadas.
- [ ] Flujo de n8n para la vendedora: producto compartido en el chat → `product_shared` → botones → `describe`.
- [ ] Crear producto desde WhatsApp (foto + costo) verificando que quien escribe es la dueña.
- [ ] Flujo de n8n: mensaje entrante → `scan` → `reply` (o modelo + `validate`) → envío por n8n → traspaso a humano si `escalate`.
- [ ] Enlazar `ResaleInquiry.conversationId` con la conversación de la bandeja.
- [ ] Dar de alta el feed en Meta Commerce Manager (fuente programada, cada hora).

## Fase 3, crecimiento
- [ ] Publicaciones programadas en Página e Instagram (requiere la app de Meta).
- [ ] Ads con presupuesto máximo, fecha de apagado y pausa automática al agotarse (spec §7.5).
- [ ] Plantillas de descripción por categoría.
