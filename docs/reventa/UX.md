# Experiencia (móvil primero)

La interfaz sigue `reymen-reventa-prototipo.html`: botones grandes, una decisión por pantalla, tarjetas redondeadas, colores con semáforo y barra inferior fija (Inicio · Productos · **＋ Agregar** · Interesados · Ventas). Todo está en español e inglés (la cookie `reymen-lang`).

## Pantallas

| Ruta | Contenido |
|---|---|
| `/portal/reventa` (Inicio) | «Hoy vendiste» y «Ganancia de hoy» (o «Todavía no hay ventas»), disponibles y apartados, alertas («Falta actualizar Marketplace», productos sin precio, ofertas debajo del piso) y los botones Agregar producto y Registrar venta |
| `?v=productos` | Lista con filtros (Todos, Disponibles, Sin precio, Apartados, Vendidos), foto, precio y estado |
| `?v=agregar` | Alta guiada en 9 pasos, una pregunta por pantalla y flecha para regresar: foto (cámara o galería) → ¿qué es? (marca y color opcionales) → estado → costo → cantidad → ganancia mínima (opcional; aquí se guarda) → ¿cuánto cuesta nueva? (pegar link y «Leer», o escribirlo) → precio sugerido («Usar este precio» / «Quiero otro precio») → lista para publicar (descripción, copiar, abrir Marketplace) |
| `?v=mensajes` | Interesados activos, su última oferta y si está escalada o apartada |
| `?v=ventas` | Últimos 7 días por canal, lista de ventas, «Ya me pagó» y «Deshacer venta» (pide motivo) |
| `?v=reportes` | Fase 3: 30 días, cuánto tarda en venderse una pieza, productos detenidos (14 y 30 días), lo que más ganancia dejó, qué conviene volver a comprar y qué conviene anunciar (reglas visibles) y las métricas del piloto |
| `?v=ayuda` | «Cómo usar»: guía paso a paso de todo el módulo (11 temas plegables y las reglas que protegen a la usuaria) |
| `?v=ajustes` | Ganancia mínima, horas de apartado y el catálogo para Meta (avanzado) |
| `/portal/reventa/producto/[id]` | Fotos, precio explicado, «Ya se vendió» y «Apartar», Marketplace, interesados con respuestas, «Corregir datos» e historial de inventario |

## Decisiones de experiencia

- **Leer precio del link:** al pegar el enlace de la tienda, «Leer» descarga esa página (solo esa, a petición de la usuaria) y toma el precio de sus datos estructurados (JSON-LD o metas de producto). Lo muestra para que ella confirme; si no puede, se escribe a mano. Protegido contra SSRF (solo https, sin IPs privadas, tope de tamaño y tiempo).
- **Excel:** «Descargar Excel» en Ventas y en «Cómo te va» baja el «Control de reventa» con el mismo formato que usaba la vendedora (tres hojas, amarillas = datos, verdes = fórmulas, resumen del mes y ranking).
- **Precio explicado en palabras:** «Nueva cuesta aprox. $3,200 · Te conviene publicarla en $2,849 · Si la vendes en eso, ganas $X · No la bajes de $Y». Si no está verificado se dice («🟡 Precio por confirmar» o «No encontré un precio seguro»). Nunca se presenta una estimación como un hecho.
- **Venta en 2 toques** después de elegir el producto: «Ya se vendió» → «Guardar venta». El precio publicado, el canal Mercado y el pago en Efectivo ya vienen puestos; se pueden cambiar con un toque. Con transferencia la venta queda «por cobrar» hasta que la usuaria confirma.
- **Un error no castiga:** «Deshacer venta» regresa la pieza al inventario. «Corregir datos» guarda la corrección, y si cambia el estado o la variante, la revisión de precio vigente se invalida.
- **Íconos, no emojis:** toda la interfaz usa íconos de lucide-react (la misma librería que el resto de ReymenApp).
- **Generar descripción:** botón en la sección Marketplace. Da un texto corto y llamativo con el producto y su precio, con «Copiar descripción» y «Generar otra». Indica si lo redactó la IA o una plantilla.
- **Marketplace asistido:** «Copiar título», «Copiar texto», «Abrir Marketplace» y «Pega el enlace». Si se vende en el mercado, se crea una tarea y aparece la alerta «Marca vendida en Marketplace» con el enlace.
- **Interesados:** «¿Sigue disponible?», «¿Cuánto cuesta?», «Ofreció $…» y «Apartar para esta persona». Las respuestas se copian; Reymen no envía nada. Las bloqueadas se muestran en rojo con su motivo.
- **Accesibilidad:** objetivos táctiles de ≥ 44 px (los botones principales miden 52 px), texto de 16 px o más en los campos, teclado numérico (`inputMode="decimal"`), cámara trasera (`capture="environment"`) y margen para la zona segura del iPhone en la barra inferior.

## Verificado

La prueba `e2e/resale.spec.ts` recorre todo el flujo en un iPhone 13 emulado: alta → fuente → «Usar este precio» → «Ya se vendió» → ganancia en Inicio. También revisa que el texto para Marketplace no tenga ni costo ni piso.

## Pendiente de experiencia

- Dictar el costo por voz («Me costó dos mil setecientos cincuenta…»).
- Identificar el producto por foto. La pasarela de IA actual solo acepta texto, así que no se finge.
- Medir con la usuaria real que el alta tome menos de 60 segundos.
