# Estado real (2026-12-11)

Estado: construido en la rama `claude/reventa-fase1` y probado en local. **No está en producción.** Se despliega primero a TEST.

19-dic-2026 · «Cambiar precio» espera a que «Ver nuevo» termine de actualizar la ficha. Regresión cubierta sin BD y e2e de dos pestañas pendiente de CI.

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

**Interesados ligados al CRM (probado):** si la organización tiene el módulo CRM, cada interesado crea o reutiliza un Lead (por teléfono o correo; sin ellos, por nombre entre los Leads de Reventa sin teléfono). Apartado y venta heredan el Lead, y el historial del cliente recibe notas de lo que preguntó, apartó y compró (precio de venta, nunca costo, piso ni ganancia). Sin CRM, Reventa funciona sola. Si el plan ya no admite más leads, el interesado se guarda igual sin enlace.

**Ganancia mínima por producto (probado):** la de Ajustes es la general; cada producto puede tener la suya (`ResaleProduct.minProfitMxn`, migración `20261218090000_resale_product_min_profit`).

**Contraste:** los colores fijos se cambiaron por la paleta del tema; el modo oscuro se revisó con capturas.

**Correcciones tras la prueba con la vendedora (probado):**
- Alta guiada de 9 pasos, una pregunta por pantalla, hasta dejar la pieza lista para publicar (`e2e/resale.spec.ts` la recorre completa).
- Fotos desde la cámara o la galería (se quitó `capture`).
- «Leer» precio del link de la tienda (`link-price.ts`, con pruebas de extracción y de SSRF). **No verificado contra mx.coach.com** desde el entorno de desarrollo (sin salida a ese sitio): si la página no publica el precio en datos estructurados o bloquea la descarga, se pide escribirlo.
- Ganancia mínima opcional y precio sospechoso; motivo opcional con opciones rápidas; ya no sale «verde» cuando el precio deja pérdida.
- Export a Excel «Control de reventa» (`/api/resale/export`), verificado al abrirlo en LibreOffice: las fórmulas calculan.
- Se quitó el «Hola» del inicio.
- Fotos: se reducen en el celular antes de subirse (lado mayor 1600 px, JPEG < ~900 KB). Las del iPhone pesaban varios MB y el proxy de TEST las rechazaba («la foto no se guardó»); también evita HEIC que no se dibuja en la vista previa (el recuadro vacío del paso 2). Se pueden elegir varias a la vez (botón «Agregar» del iPhone), en el alta y en la ficha, sin importar si el producto está disponible, apartado o vendido. Probado en e2e con una foto de > 1.5 MB.
- «Omitir» en ganancia mínima (usa la general o solo protege el costo) y en «¿Cuánto cuesta nueva?» (pone su propio precio; sirve para vender al precio de tienda o más). Si con referencia pone más caro que nueva, la guía pide dónde comprobó que está agotada.

**Interfaz:** todos los emojis se cambiaron por íconos de lucide-react. Nueva pestaña «Cómo usar» (`?v=ayuda`) con la guía completa del módulo en 11 temas.

**Fase 3 (probado):**
- Reporte de 30 días: canal, rotación, detenidos, top, recompra y qué anunciar (reglas fijas).
- Métricas del piloto: productos por semana, % con precio verificado, mensajes bloqueados y revisiones de precio.

**Pruebas:** `npx vitest run src/lib/resale` da 67/67 (72 con las de traducción). `e2e/resale.spec.ts` da 1/1 en un iPhone 13 emulado. Typecheck y lint de los archivos nuevos están limpios.

**Revisión funcional del 11-dic (probado con pruebas automáticas):**
- P0: venta bloqueada sin precio aprobado; pérdida con confirmación propia y «Perdiste $X» en rojo; motor de precio con sugerencia válida de un toque (Coach 2,999/2,899–2,900, sérum 349/349); más caro que nuevo con motivo, fuente, fecha y explicación auditados.
- P1: «Ver contacto» abre `/portal/leads/{id}` (solo con CRM). Oportunidad por interesado que avanza de etapa, tareas ligadas al contacto que se cierran solas, notas sin duplicar con folio de venta. Alertas que se limpian: oferta escalada al vender, al decir «No compró», con una oferta nueva o con «Ya le contesté»; deshacer venta restaura al interesado y quita el aviso de Marketplace (antes no corría: `cancelSale` hacía `return` antes de esa parte). Historial de interesados plegado. «Borrar producto», merma y deshacer venta con confirmación en pantalla; ocultos en productos sin piezas. Descripción rotulada «con IA» o «(plantilla)»; «Leer» siempre visible con resultado en pantalla; aviso de que la foto no se reconoce.
- P2: piso explicado en línea; textos sin género («Si se vende en eso…», «es para ti»); «Cómo vas usando Reymen» en vez de «Métricas del piloto»; «Registrar una venta» → «Toca el producto que vendiste»; Mercado físico + Efectivo solo si no está en Marketplace; selector de cantidad; «Ya vino y pagó»; interesado con nombre primero y botón «Agregar interesado»; apartado con teléfono, hora exacta de liberación y «Sin anticipo»; búsqueda de productos; filtros sin barra cortada; barra inferior en la ficha; motivos guardados en español; fechas en America/Monterrey (también notas del contacto en CRM).
- Pruebas: `src/lib/resale/review-dec11.integration.test.ts` (11) + `pricing.test.ts` (22, con prueba de propiedades) + ajustes en `inventory.integration.test.ts`; e2e actualizado.

**Ronda 2 del 11-dic (probado con pruebas automáticas):**
- Fotos: causa real encontrada y reproducida (403 por comparar el origen detrás del proxy) y corregida; vista previa permitida en la CSP; el alta no avanza si la foto falla («Reintentar subir foto» / «Seguir sin foto»); en la ficha cada foto muestra vista previa mientras sube y «Reintentar» si falla. e2e con fallo simulado.
- Descripción: tope de 8 s para la IA, plantilla que ya no se bloquea con números del nombre, texto mínimo de respaldo y, en el alta, opción de escribirla a mano. Nunca «Generando…» eterno.
- Estados: Inicio = Interesados; respuestas viejas se borran al cambiar el estado; deshacer venta con Marketplace vendido pide reactivarla; producto agotado sin «Apartar», sin interesados nuevos, sin cambiar precio, sin descripción ni enlace nuevos.
- CRM: «Tarea»/«Completada» en vez de «Pendiente»; una sola tarea de cobro por apartado; nota en cada apartado; contacto y oportunidad con la misma etapa; fechas del encabezado e historial en la zona de la organización; recuadro que explica Oportunidades, etapas y «Valor en juego» en contactos de Reventa.
- Sobreprecio: evidencia basura rechazada en pantalla y servidor. Ventas: «Perdiste/Pérdida $X» en rojo también en registros viejos y totales.
- Venta: «¿Ya tienes el dinero?» sin marcar; «1 pieza» visible; «Mercado físico = tianguis, bazar o en persona».

**Ronda 3 del 12-dic (probado con pruebas automáticas):** «Ver contacto» sin 404 (fusión del CRM ahora mueve lo de Reventa y se reparan vínculos viejos), miniaturas con portada siempre presente (también en Interesados y Ventas), descripción guardada en el producto (no se reemplaza sin confirmar), respuesta sugerida a ofertas bajas que no se pierde al recargar, producto agotado solo como historial, transición inversa del CRM al liberar o deshacer, formularios a la vista, «tus contactos» en vez de «CRM», sin autocompletar teléfonos viejos, vencimiento de la tarea de oferta hoy a las 8 pm de Monterrey. Pruebas: 5 nuevas de integración (incluido el flujo completo oferta → apartado → liberar → apartar → vender → deshacer), fusión en `src/actions/leads.test.ts` y e2e con miniatura, descripción guardada, contraoferta tras recargar, formulario a la vista y borrar producto.

**Ronda 4 del 14-dic (probado con pruebas automáticas):** sin interesados ni oportunidades duplicados (reutiliza por teléfono/nombre, con candado; junta los viejos), apartado con confirmación (persona, precio acordado, horas, sin anticipo, aviso y bloqueo debajo del piso), respuesta sugerida a la vista con «Copia esta respuesta» y botón grande, CRM viejo reconciliado, «precio en tienda», «Perderías $X», explicación cuando un botón está apagado, pasos para marcar vendido en Facebook después de vender, apartado que precarga a quien ya preguntó. Pruebas: 5 nuevas de integración (incluido el flujo de María: oferta → apartar → liberar → volver a apartar → vender → deshacer con una sola fila y una sola oportunidad, y dos altas simultáneas) y e2e con la confirmación de apartado y la venta desde el apartado.

**Ronda 5 del 15-dic (probado con pruebas automáticas):** restricción única en la base por negocio + producto + teléfono normalizado, «Ya estaba registrada», una sola oportunidad abierta por contacto y producto, apartado con anticipo y confirmación explícita debajo del piso, «Copiado ✓», «Precio en tienda (nuevo)», «Perderías», sin «café café», ganancia mínima real en «Cómo usar», explicación cuando la oferta no es número. La prueba de aceptación de 7 pasos está automatizada en `src/lib/resale/review-dec11.integration.test.ts` («prueba de aceptación…») y en el e2e.

**Ronda 6 del 14-dic (probado con pruebas automáticas y con la migración sobre datos sembrados como los de TEST):** migración que junta los duplicados de todos los productos sin abrir fichas (3 filas y 3 oportunidades de la misma persona → 1 y 1, con teléfono, oferta, tarea y auditoría conservados), índice único de oportunidad por interesada, «Reventa: estado actual» en el contacto, precio aprobado estable al deshacer y formulario de cambio que parte de él, sin pasos intermedios viejos que bloqueen, glosario de CRM/Dashboard/etapas y menú «Clientes (CRM)» / «Resumen (Dashboard)» en negocios con Reventa, explicación del costo inválido en el alta, sin «café café», sin «a.m..» y sin «Liberado por la usuaria». Pruebas: 5 nuevas de integración (precio tras deshacer, estado actual, índice de oportunidad, textos, nombre con espacios) y e2e con deshacer venta + cambio de precio + apartado genérico con nombre con espacios. El nombre sin espacios reportado en TEST no se reprodujo (D53).

**Ronda 8 del 15-dic (probado con pruebas automáticas):** piso automático = costo + gastos + ganancia mínima en alta, cambio de precio y edición (en vivo, se recalcula al guardar, bajarlo exige confirmación en pantalla y servidor); respuestas a ofertas etiquetadas Aceptar / Contraofertar / Rechazar sin contradicción (oferta de $2,700 con piso $2,500 → Aceptar recomendada + Contraofertar); «Ya se vendió» pregunta quién lo compró, precarga su oferta, liga la venta y avisa quiénes quedarán como «No compró», y «Ya me lo compró» en cada tarjeta; borrar en «Más acciones» con efectos explicados y cierre de interesadas/oportunidades; cambios de etapa de Reventa en el historial del contacto; «Mensajes (Inbox)», «Agregar contacto» y glosario con Inbox, lead, Score AI y pipeline. Pruebas: 5 de integración nuevas y un e2e nuevo con las 5 tareas del criterio (oferta $2,700, piso al editar, venta a la compradora, ganancia $900). El nombre sin espacios sigue sin reproducirse (D53).

**Cierre ronda 9 del 15-dic (probado con pruebas automáticas):** miniaturas de Productos y Ventas con respaldo y sin carga diferida, compradora obligatoria o preseleccionada antes de ver el precio, canal/pago marcados con relleno y palomita, aviso de producto duplicado, «Perdido / dañado» en vez de «Vendido» para la última pieza perdida, «Atrás» sin paso en blanco. Pruebas: 3 de integración (perdido/dañado, duplicado, espacios en nombre, título y descripción) y e2e con duplicado y «Atrás». Los espacios perdidos no se reproducen en código (iPhone y Android emulados, teclado tecla por tecla): falta comparar en TEST lo guardado en la base contra lo que se ve (D53).

**Ronda 10 del 15-dic (probado con pruebas automáticas):** «Atrás» conserva el precio del alta, ganancia mínima editable en «Poner mi precio» con piso y ganancia en vivo, una sola respuesta principal (Aceptar con «Si aceptas, ganas $X») y las demás en «Otra opción», canal heredado de la interesada, compradora preseleccionada explicada, descripción propia incluida en el texto de Marketplace, miniatura real en Ventas verificada en e2e.

**Ronda 11 del 15-dic (probado con pruebas automáticas y en build de producción local):** normalizador único de texto libre (espacios raros → espacio normal), descripción del producto como cuerpo de la plantilla de Marketplace, aviso de duplicado en el servidor al guardar sin crear nada hasta confirmar, llave del alta contra doble toque, pulido de contraoferta, «No compró = Perdido», «Sin precio» sin repetir y motivo en oportunidades de productos borrados. Pruebas: 3 de integración (espacios raros en interesada/contacto/apartado/producto, descripción en la plantilla al recargar y regenerar, duplicado sin acentos e idempotencia) y un e2e (duplicado al guardar → Cancelar deja un solo producto; interesada escrita con espacio de ancho cero).

**Cierre del 15-dic (prompt maestro):** auditoría A/B/D con matriz en `ACEPTACION_FINAL.md`, veredicto **supervisado**. Pruebas nuevas: `acceptance-final.integration.test.ts` (14), `leads-rename.test.ts` (3), `photos/[id]/route.test.ts` (3) y e2e (descripción una vez, duplicado con precio y piso, Cancelar conserva el alta, recargar y continuar, Ventas e Inicio sin recargar). Pendiente: correr D en TEST, iPhone real (teclado, HEIC, sesión), backup/restore y rendimiento antes de producción.

**Ronda 13 del 15-dic (probado con pruebas automáticas):** pantalla actualizada antes del aviso, oferta arriba del precio aceptada al precio publicado, respuesta condicional antes de apartar, «Ya la marqué vendida» con confirmación y deshacer, duplicado con «Ver» y «Cancelar», búsqueda por palabras, formulario de interesada limpio, desglose de piezas y deshacer «dañada», simular vencimiento solo en TEST, precio intermedio recalculado y decimales. Matriz en `ACEPTACION_FINAL.md` (sección «Ronda 13»). Pendiente: iPhone real y la corrida D en TEST.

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
