# Prompt para Codex — Módulo Reymen Reventa

> Instrucción de uso: abre Codex dentro del repo `ReymenSolutions/ReymenApp`. Adjunta o coloca en el repo estos dos archivos antes de pegar el prompt:
>
> - `reymen-reventa-spec-tecnica-marketplace-precios.md`
> - `reymen-reventa-prototipo.html`
>
> Ruta sugerida dentro del repo: `docs/reventa/`.

---

```text
Trabaja dentro del repositorio ReymenSolutions/ReymenApp.

TAREA
Construye el piloto del módulo Reymen Reventa dentro de Reymen App. No es una app separada. Es una experiencia móvil muy simple para una revendedora que vende productos variados por Facebook Marketplace y en un mercado físico, con poca experiencia tecnológica y sin facilidad para hacer cuentas o fórmulas.

La usuaria debe poder:
1. Agregar un producto con foto y costo en menos de 60 segundos.
2. Ver un precio sugerido explicado en lenguaje simple.
3. Confirmar precio publicado y precio piso sin calcular nada.
4. Vincular manualmente su publicación de Marketplace.
5. Registrar apartados y ventas en pocos toques.
6. Ver cuánto vendió y cuánto ganó sin capturar fórmulas.

FUENTES DE VERDAD
Lee completos antes de escribir código:
- docs/reventa/reymen-reventa-spec-tecnica-marketplace-precios.md
- docs/reventa/reymen-reventa-prototipo.html

La spec manda en arquitectura, reglas y alcance. El prototipo manda en simplicidad, lenguaje y flujo visual. Si detectas una contradicción, detente y repórtala antes de implementar esa parte.

No inventes precios, costos, productos, clientes, ventas, métricas ni integraciones. Los datos de ejemplo del prototipo son solo ejemplos visuales, no datos reales para sembrar en producción.

ALCANCE DE ESTA PRIMERA ENTREGA: FASE 1
Implementa únicamente el piloto mínimo:
- Alta rápida de producto por foto, costo y cantidad.
- Identificación asistida editable de marca, modelo, variante, categoría y estado. Si no existe todavía un servicio de IA reutilizable, deja una interfaz clara y un fallback manual; no simules una IA que no existe.
- Investigación de precios con evidencia: fuente, URL, fecha, variante, condición, precio observado y si es precio vendido o publicado.
- Motor determinístico de precios con reglas duras.
- Aprobación humana de precio publicado y precio piso.
- Lista móvil de productos con estados Disponible, Apartado y Vendido.
- Vinculación manual de publicación de Facebook Marketplace mediante URL.
- Registro asistido de interesado, oferta, apartado, venta y “no compró”.
- Respuesta sugerida para copiar a Marketplace, validada por las reglas de precio.
- Registro de venta en mercado físico o Marketplace.
- Resumen simple de ventas y ganancia.
- Auditoría de precios, cambios de estado, ventas, cancelaciones y overrides.

NO construyas todavía:
- Publicación automática en Marketplace personal.
- Lectura automática de la bandeja personal de Marketplace.
- Bots de navegador, scraping con sesión iniciada, extensiones que simulen clics ni uso de contraseñas de Facebook.
- Agente autónomo en Messenger, Instagram o WhatsApp. Solo deja interfaces y modelos preparados si encajan sin sobreingeniería.
- Ads.
- CFDI.
- Pagos dentro de Reymen.
- Mayoreo, pallets, sucursales complejas, personal o lealtad.

PRIMERO: AUDITORÍA DEL REPO
Antes de modificar código, haz una auditoría breve y de solo lectura:
1. Confirma stack, estructura, autenticación, multi-tenancy y patrón de módulos.
2. Revisa si ya existe RETAIL, CRM, AI_WHATSAPP, bandeja de mensajes, subida de fotos, QR, auditoría y ventas transaccionales.
3. Identifica qué se reutiliza y qué debe crearse.
4. Decide con evidencia si Reventa debe ser:
   a) un modo/perfil RESALE dentro de RETAIL, o
   b) un módulo RESALE separado.
5. Reporta riesgos, archivos que tocarás y plan por pasos.

No asumas que el estado del repo de noviembre de 2026 sigue vigente. Verifica el código actual.

Si la auditoría muestra que una decisión de producto bloquea la implementación, pregunta antes de seguir. Si no bloquea, continúa con la opción más simple y documenta la decisión.

ARQUITECTURA Y REGLAS GENERALES
- Todo debe ser multi-tenant por organizationId.
- Ninguna consulta puede devolver datos de otra organización.
- Protege rutas, server actions y APIs con el sistema de módulos/permisos existente.
- Montos con Decimal, nunca float. Moneda MXN.
- Fechas guardadas en UTC y mostradas en America/Monterrey.
- Costo, precio piso y ganancia son internos. Nunca deben aparecer en descripciones, mensajes al cliente ni respuestas sugeridas.
- Reymen es la fuente de verdad de inventario, precios aprobados, apartados y ventas.
- La IA puede proponer y redactar, pero nunca es fuente de verdad para precio, stock, autenticidad, estado del producto o pago.
- Toda venta y apartado debe ser transaccional e idempotente.
- No se puede vender dos veces la última pieza.
- Una captura de conversación no crea apartado ni venta sin confirmación humana.
- Una captura de transferencia no marca una venta como pagada sin confirmación humana.

MODELO DE DATOS
Implementa o adapta los modelos descritos en la spec:
- ResaleProduct
- ResaleProductPhoto
- PriceResearch
- PriceEvidence
- ApprovedPrice
- ChannelListing
- Conversation y ConversationMessage, solo si no existe una bandeja reutilizable
- Offer
- Reservation
- ResaleSale y ResaleSaleItem
- AuditLog, reutilizando el existente si ya hay uno

Reutiliza CRM para leads/clientes. No crees otra tabla de personas si ya existe una adecuada.

ApprovedPrice debe versionarse. Cambiar un precio crea una versión nueva y conserva historial, evidencia, aprobador, vigencia y motivo de override si aplica.

ChannelListing debe soportar Facebook Marketplace con syncMode MANUAL o ASISTIDA, URL externa, precio publicado, estado y tarea pendiente de actualización manual.

MOTOR DE PRECIOS: REGLAS NO NEGOCIABLES
Separa identificación, investigación, cálculo, aprobación y comunicación.

El motor debe guardar evidencia y calcular:
- costo total unitario
- precio nuevo verificado
- techo de mercado
- piso rentable
- precio publicado sugerido
- precio piso sugerido
- nivel de confianza
- fecha de investigación y vencimiento

Reglas duras en backend, no solo en prompts:
- Precio publicado sugerido <= techo de mercado.
- Precio publicado sugerido <= precio nuevo verificado, salvo escasez documentada y override humano con motivo.
- Precio piso sugerido >= costo total + ganancia mínima configurada.
- Precio piso sugerido <= precio publicado sugerido.
- Si el piso rentable supera el techo de mercado, marcar MARGEN_INSUFICIENTE. No inflar el precio para forzar ganancia.
- Si la variante no está identificada con confianza suficiente, estado PRECIO NO VERIFICADO y sin precio automático.
- Si las fuentes equivalentes varían más de 20% sin explicación, bajar confianza y pedir revisión.
- No mezclar sin marcar: mayoreo, outlet, preventa, réplicas, otra variante, otro estado o accesorios distintos.
- No usar precio tachado si existe precio vigente menor comparable.
- La evidencia vence según categoría. Precio vencido no puede usarse para publicar ni responder sin revalidación o confirmación explícita.

CASO DE PRUEBA OBLIGATORIO
Producto: Coach Nolita 19.
Costo: $2,750 MXN.
Precio nuevo comparable informado: aproximadamente $3,200 MXN.
Sugerencia inválida anterior: $3,800-$3,899 MXN.

El sistema debe:
- Rechazar $3,899 por superar el precio nuevo comparable.
- No presentar ese precio como válido.
- Sugerir un precio dentro del techo calculado.
- Con la referencia actual y sujeto a confirmar variante/estado/accesorios, permitir una salida como publicar en $2,999 y piso de $2,899.
- Mostrar ganancia estimada de $249 al precio publicado y $149 al piso, antes de gastos adicionales.
- Advertir en lenguaje simple: “Margen delgado: la compraste cerca del precio de nueva”.

NEGOCIACIÓN Y VALIDADOR
La escalera de negociación vive en backend: precio publicado, concesiones permitidas y piso absoluto.

El agente o generador de respuestas:
- Solo puede mencionar precios aprobados o valores de la escalera vigente.
- No puede aceptar ofertas debajo del piso.
- Debe escalar a la usuaria cualquier oferta debajo del piso.
- No puede prometer autenticidad garantizada, envío gratis, entrega inmediata, apartado sin vencimiento ni pago confirmado sin datos autorizados.
- Si falta precio aprobado o inventario confiable, debe decir que lo confirma y escalar.

Implementa un validador determinístico de salida:
1. Extrae cantidades monetarias del texto generado.
2. Las compara contra precios aprobados, escalera permitida y oferta del cliente cuando corresponda.
3. Verifica disponibilidad contra inventario.
4. Bloquea promesas no autorizadas.
5. Si falla, no muestra la respuesta como lista para enviar; guarda el borrador, motivo y crea tarea para la usuaria.

El validador debe tener pruebas automatizadas. Debe funcionar aunque el modelo ignore instrucciones.

EXPERIENCIA DE USUARIO
Diseña móvil primero, siguiendo el prototipo. La usuaria tiene poca experiencia tecnológica y no se le dan los números.

Principios:
- Una acción principal por pantalla.
- Botones grandes, mínimo 48 px de alto.
- Texto simple y directo. Evita SKU, CRM, conversión, margen bruto y otros términos técnicos en la vista principal.
- Foto y voz antes que formularios largos. Si la voz no se implementa en Fase 1, deja el flujo preparado sin fingir que funciona.
- La app hace todas las cuentas.
- Confirmaciones con foto, precio grande y botones “Sí” / “Corregir”.
- Semáforo de precio siempre acompañado de texto, nunca solo color.
- Permitir corregir y deshacer.
- Funcionar bien con una mano y con luz exterior.
- No perder foto ni datos si se cierra la app durante el alta. Si implementas guardado local, marca claramente “Pendiente de guardar” hasta sincronizar.

Navegación inferior máxima:
- Inicio
- Productos
- Agregar, botón central grande
- Mensajes
- Ventas

Pantallas mínimas:
1. Inicio: vendido hoy, ganancia hoy, disponibles, apartados y alertas accionables.
2. Agregar: foto, costo/cantidad, confirmar producto, precio sugerido.
3. Precio: precio publicado, piso, ganancia estimada y explicación simple.
4. Productos: tarjetas con foto, nombre, precio, estado y canal.
5. Detalle de producto: publicación Marketplace, interesados, ofertas, apartado, venta y correcciones.
6. Mensajes asistidos: conversaciones o registros que necesitan respuesta, respuesta sugerida para copiar y acciones rápidas.
7. Registrar venta: confirmar precio final, canal y método de pago.
8. Ventas/resumen: vendido, costo de mercancía vendida, ganancia, mejor producto y productos detenidos.

Textos de ejemplo obligatorios en tono:
- “¿Cuánto te costó?”
- “Te conviene publicarla en $2,999”
- “Si la vendes en eso, ganas $249”
- “No la bajes de $2,899”
- “No encontré un precio seguro”
- “Ya se vendió”
- “Recuerda marcarla vendida en Marketplace”

MARKETPLACE ASISTIDO
Implementa:
- Generación de título y descripción desde datos confirmados.
- Copiar texto de publicación.
- Pegar o compartir URL de Marketplace para vincularla.
- Extraer ID externo solo si el formato lo permite de forma confiable; si no, guardar URL completa.
- Botones rápidos: Interesado, Ofertó, Apartado, Vendido, No compró.
- Captura o texto pegado con extracción asistida y confirmación humana, si ya existe infraestructura segura para archivos/OCR. Si no existe, deja el registro manual y documenta la fase siguiente.
- Respuesta sugerida para copiar.
- Tarea y enlace directo para marcar vendida la publicación cuando el producto se venda por otro canal.

No prometas sincronización automática con Marketplace personal.

VENTAS Y APARTADOS
- Apartado con vencimiento configurable y liberación automática.
- Producto apartado no puede venderse a otra persona sin liberación explícita.
- Venta transaccional: validar inventario, crear venta, descontar stock, registrar movimiento/auditoría y actualizar estados en un solo paso.
- Idempotency key para evitar duplicados por doble toque o reintento.
- Cancelación o deshacer venta con auditoría y regreso de inventario.
- Al vender, crear tarea manual para Marketplace y marcar agotado en canales internos/sincronizables.
- Ganancia calculada desde precio final, costo y gastos registrados. No capturar ganancia a mano.

SEGURIDAD Y PRIVACIDAD
- Roles mínimos: propietaria, ayudante y administrador Reymen, adaptados al sistema existente.
- No guardar contraseñas de Facebook, Instagram o WhatsApp.
- Tokens externos cifrados y solo en servidor.
- Archivos y capturas con acceso restringido.
- No pedir ni guardar códigos de verificación de clientes.
- Alertas antifraude básicas: captura de pago, sobrepago, enlaces sospechosos, presión y solicitud de códigos.
- Auditoría de acciones de IA y validaciones bloqueadas.

PRUEBAS Y CRITERIOS DE ACEPTACIÓN
Agrega pruebas automatizadas para reglas críticas y verifica manualmente el flujo móvil.

Debe cumplirse:
1. Alta básica en menos de 60 segundos en prueba de usabilidad.
2. Ningún producto sin precio aprobado puede ofrecerse en respuesta sugerida.
3. Coach Nolita 19 rechaza $3,899 con referencia nueva de $3,200.
4. Ninguna respuesta contiene un precio fuera de la escalera aprobada.
5. Oferta debajo del piso escala a humano.
6. Dos intentos simultáneos de vender la última pieza producen una sola venta.
7. Venta en mercado crea tarea para marcar vendida la publicación de Marketplace.
8. Apartado vencido libera inventario y deja auditoría.
9. Captura de Marketplace no crea venta sin confirmación.
10. Captura de pago no marca pagado sin confirmación.
11. Registrar venta toma máximo tres toques después de elegir producto.
12. Resumen muestra ganancia sin fórmulas capturadas por la usuaria.
13. Precio no verificado se muestra como tal.
14. Costo y piso nunca aparecen en mensajes al cliente.
15. Cambios de precio conservan historial y motivo.
16. Una organización no puede ver ni modificar datos de otra.

DOCUMENTACIÓN
Actualiza o crea en docs/reventa/:
- README.md
- ARCHITECTURE.md
- DATABASE.md
- PRICING_RULES.md
- UX.md
- TASKS.md
- PROGRESS.md
- DECISIONS.md
- HANDOFF.md

La documentación debe permitir que otro agente continúe sin rehacer el trabajo.

FORMA DE TRABAJAR
1. Auditoría del repo y plan.
2. Esquema/migraciones.
3. Servicios de precios, inventario, apartados y ventas con pruebas.
4. APIs/server actions con permisos.
5. UI móvil siguiendo el prototipo.
6. Marketplace asistido y respuestas validadas.
7. Resumen y alertas.
8. Pruebas, revisión de accesibilidad móvil y documentación.

Haz commits pequeños y descriptivos si el flujo del repo lo permite. No hagas cambios destructivos ni migraciones sin revisar compatibilidad. No borres datos existentes.

ENTREGA
Al terminar, reporta:
- Qué construiste.
- Qué reutilizaste del repo.
- Qué quedó fuera y por qué.
- Cómo probar el flujo completo.
- Resultado de pruebas automatizadas.
- Riesgos o decisiones pendientes.
- Capturas o rutas de las pantallas principales si el entorno lo permite.

No declares terminado algo que solo sea maqueta, dato sembrado o integración simulada. Distingue claramente: funcionando, parcial, pendiente y bloqueado.

ANEXO — FASES 2 Y 3: CONTEXTO FUTURO, NO CONSTRUIR EN ESTA ENTREGA
Este anexo existe para que diseñes la Fase 1 sin bloquear el crecimiento. No implementes Fase 2 ni Fase 3 hasta que Reynol lo autorice explícitamente en una tarea posterior. Solo deja modelos, interfaces y documentación preparados cuando sea natural y no complique el piloto.

FASE 2 — AGENTE EN CANALES OFICIALES DE META
Objetivo: atender y cerrar ventas desde Página de Facebook, Instagram profesional y WhatsApp Business Platform, usando el mismo inventario y precios aprobados de la Fase 1.

Alcance futuro:
- Conectar Página de Facebook e Instagram profesional mediante Messenger Platform.
- Conectar WhatsApp Business Platform con número dedicado de negocio.
- Webhooks HTTPS con verificación de firma, deduplicación por ID externo, reintentos seguros e idempotencia.
- Bandeja unificada en Reymen: conversaciones que necesitan respuesta, respondidas por IA y apartados.
- Agente de ventas con herramientas internas de solo lectura para consultar producto, disponibilidad, precio publicado, escalera de negociación y reglas de entrega.
- Validador determinístico de salida antes de enviar cualquier mensaje.
- Apartados creados desde conversación, con vencimiento y liberación automática.
- Traspaso a humano en cualquier momento, visible para la usuaria.
- Catálogo de Meta sincronizado desde Reymen para Página, Instagram y anuncios futuros: SKU, título, descripción, precio aprobado, disponibilidad, condición, marca e imagen.
- Al agotarse un producto, marcarlo fuera de stock en catálogo y dejar de ofrecerlo en todos los canales oficiales.
- Registro de origen de conversación, consentimiento cuando aplique, costos de WhatsApp y resultado comercial: interesado, apartado, venta o no compró.
- Respeto de ventanas de mensajería, plantillas y políticas vigentes de Meta. Verificar la documentación oficial al momento de implementar; no asumir reglas viejas.

Reglas que se mantienen en Fase 2:
- Marketplace personal sigue siendo asistido. No se automatiza su bandeja ni se publica en nombre del perfil personal.
- El agente nunca inventa precios, stock, autenticidad, estado, envío o pago.
- Ofertas debajo del piso se escalan a la usuaria.
- Costo, piso y ganancia nunca se muestran al cliente.
- Una venta sigue siendo transaccional e idempotente entre mercado físico, Marketplace asistido y canales oficiales.

Criterios futuros de aceptación Fase 2:
- Un mensaje entrante oficial crea o actualiza conversación sin duplicados.
- El agente responde solo con precio e inventario aprobados.
- El validador bloquea precios no autorizados y promesas no permitidas.
- La usuaria puede tomar control humano sin que la IA siga respondiendo.
- Un apartado desde chat bloquea la última pieza en los demás canales.
- Una venta en mercado físico impide que el agente siga ofreciendo el producto.
- El catálogo refleja precio y disponibilidad correctos.
- Se puede auditar qué respondió la IA, con qué datos y qué validación pasó.

FASE 3 — CRECIMIENTO, CONTENIDO Y ADS
Objetivo: vender más solo después de demostrar en el piloto que la usuaria registra productos y ventas, responde rápido y mantiene inventario confiable.

Alcance futuro:
- Publicaciones programadas para Página e Instagram desde productos aprobados.
- Sugerencias de contenido por categoría, temporada y rotación, sin alterar fotos para ocultar defectos o cambiar el producto real.
- Recomendación de productos para anunciar según margen, existencia, rotación y demanda en mensajes.
- Campañas Click-to-WhatsApp y Click-to-Messenger con presupuesto máximo, fecha de apagado y pausa automática por agotado.
- Ads de catálogo solo para categorías o productos con existencia repetible y margen suficiente.
- Medición por conversación, apartado, venta y ganancia registrada, no solo clics o alcance.
- Alertas de productos detenidos y sugerencias de bajar precio, volver a publicar o retirar.
- Reportes de rotación, categorías rentables, productos que conviene volver a comprar y compras con margen insuficiente.
- Plantillas por categoría para alta, descripción, respuestas y negociación.
- Evaluación de una versión vendible para otras revendedoras y bazares, con planes y límites por organización.

Reglas que se mantienen en Fase 3:
- No pautar piezas únicas a punto de agotarse sin regla de pausa inmediata.
- No anunciar productos sin precio aprobado e inventario actualizado.
- No gastar en ads si el margen no soporta el costo por contacto y cierre esperado.
- No prometer resultados de campaña ni inventar métricas.
- Toda recomendación de precio sigue pasando por evidencia, motor de reglas y aprobación humana.
- La experiencia principal sigue siendo simple; reportes y configuración avanzada quedan en vistas secundarias.

Criterios futuros de aceptación Fase 3:
- Ningún anuncio activo apunta a producto agotado o precio vencido.
- Cada campaña tiene presupuesto máximo y apagado automático.
- Reymen puede atribuir conversaciones, apartados y ventas a la campaña de origen cuando Meta entregue esa información.
- La usuaria ve en lenguaje simple cuánto se gastó, cuántas ventas salieron y cuánta ganancia quedó.
- Las recomendaciones de compra y precio muestran evidencia y nivel de confianza.

ORDEN DE EJECUCIÓN
1. Fase 0: validación operativa y auditoría.
2. Fase 1: piloto mínimo. Esta es la única fase autorizada por este prompt.
3. Revisión con la usuaria real y métricas de 30 días.
4. Fase 2: solo con autorización explícita posterior.
5. Fase 3: solo si Fase 2 y las métricas justifican inversión en crecimiento y ads.

Si durante la Fase 1 detectas que una decisión cerraría la puerta a Fase 2 o 3, documéntala y propón la alternativa simple. No construyas funciones futuras “por si acaso” si retrasan o complican el piloto.
```
