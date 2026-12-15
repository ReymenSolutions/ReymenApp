# Decisiones

**D1. Módulo separado `RESALE`, sin depender de RETAIL.** La cadena de Codex que construye RETAIL (#195 y #197–#200) va 137 commits atrás de `main` y no tiene pruebas. Siguiendo la spec §3 (opción 2), Reventa es un módulo propio que reutiliza piezas comunes (AuditLog, Task, Lead, módulos comerciales, fotos con sharp y rate limit). Si RETAIL llega a `main`, se pueden compartir servicios después.

**D2. No se reutiliza `Conversation` de la bandeja para Marketplace.** Ese modelo supone que la IA maneja la conversación (`aiHandled` es true por defecto) y que hay un canal oficial. Marketplace personal no tiene API, así que se usa `ResaleInquiry`, con un `conversationId` opcional para enlazarlo en la Fase 2.

**D3. Contradicción en el caso Coach (pendiente de que Reynol confirme).** El factor de 90 % da un techo de $2,880, pero la spec espera $2,999 / $2,899. El motor sugiere dentro del techo y marca margen insuficiente. La persona puede aprobar $2,999 / $2,899 con motivo escrito porque queda por debajo del precio de nueva. $3,899 siempre se rechaza. Los factores se pueden configurar en `ResaleSettings.ceilingFactors`.

**D4. La ganancia mínima es obligatoria por organización.** Si no está configurada, no hay sugerencia de precio. No se inventa un valor por defecto. En las pruebas se usa $149, que sale del caso Coach.

**D5. El apartado dura 24 h por defecto** y se puede configurar entre 1 y 168 h. No hay anticipo (pendiente de la spec §13, punto 4).

**D6. Confianza MEDIA.** Hay sugerencia, pero la interfaz la muestra «por confirmar» y el backend exige `confirmedManual`. Así se cumple «no disfrazar una estimación como dato confirmado» sin dejar a la usuaria sin ayuda.

**D7. El piso nunca aparece en mensajes**, salvo cuando coincide con la oferta del propio cliente (aceptarla no revela nada nuevo). En una contraoferta debajo del piso se ofrece el menor escalón, nunca el piso.

**D8. Respuestas sugeridas con plantillas fijas.** `runAiCall` solo acepta texto y no hay presupuesto aprobado para IA en este módulo. Para cuando exista un modelo, `agentValidate` valida su texto libre (Fase 2).

**D9. Las ventas directas no tocan lo apartado.** Vender sin indicar un apartado solo descuenta piezas libres. Para vender una pieza apartada se usa «Ya pasó y pagó» sobre ese apartado.

**D10. Precio debajo del piso al vender:** se permite con la casilla «Sí la vendí así», queda auditado (`belowFloor`) y la ganancia puede ser negativa. Refleja lo que pasó en realidad.

**D11. Fase 2 sin envío.** Reymen devuelve el texto aprobado (`send`) y n8n es quien lo envía. En TEST no hay ningún canal conectado: nada sale hacia fuera.

**D12. Feed de catálogo con llave en la URL.** Meta Commerce Manager lee una URL programada. Sin una llave válida se responde 404. La llave se puede rotar o apagar desde Ajustes, y el CSV neutraliza fórmulas (`=`, `+`, `-`, `@`).

**D14. «Generar descripción» con IA real y red de seguridad.** Se usa la pasarela de IA de la plataforma (registra uso y presupuesto por organización) solo con los datos capturados. El texto pasa por el validador y debe traer el precio publicado. Si la IA no está configurada, falla o su texto no pasa, se usa una plantilla determinística y se dice cuál se usó: no hay IA simulada. Se puede apagar con `RESALE_AI_DESCRIPTIONS=off`.

**D15. Botón de descripción en WhatsApp.** Lo ofrece el backend (`product_shared` → botón `resale_describe:<id>` → `describe`). Reymen no envía: n8n manda el mensaje y los botones. Funciona en cuanto se conecte el número.

**D16. Interesados ligados al CRM, sin sacarlos de Reventa.** El interesado sigue pegado al producto (oferta, apartado, venta), porque el CRM no conoce precios ni inventario. Si la organización tiene CRM, se crea o reutiliza el Lead con el mismo camino que usa Realty (`withPlanCapacity`, `phoneKey`, enlace de conversaciones, auditoría, métrica) y se agregan notas al historial. El chat del agente vive en Agentes IA y la bandeja, no en Reventa.

**D17. Ganancia mínima por producto.** Es opcional: si está vacía, se usa la general. Así una pieza que deja poco no hereda una exigencia que no le aplica.

**D18. Ganancia mínima opcional.** En la prueba con la vendedora quedó claro que un mínimo fijo no sirve para todo (jabón de $75 → $130; bolsa de $2,750 → $2,999). Sin mínimo, el piso es el costo; cada producto puede tener el suyo.

**D19. Motivo opcional al romper una regla.** Exigirlo frenaba a la vendedora. Ahora es opcional con motivos rápidos; si no hay, el historial guarda «Decisión de la vendedora». Más caro que nueva sigue bloqueado salvo escasez documentada.

**D20. Leer el precio del link pegado.** No es scraping: es una sola página que la usuaria pegó, a petición suya, y el precio se confirma antes de usarse. Si el sitio bloquea o no publica datos estructurados, se escribe a mano.

**D21. Export a Excel con `exceljs`.** Se replica la hoja «Control de reventa»: «Precio de venta» es el promedio real vendido (o el publicado si no se ha vendido) y «¿Cuántos compré?» = existencia + vendidas, para que «Me quedan» coincida con Reymen. Los rangos se amplían si hay más de 60 productos.

**D13. Métrica «ventas registradas el mismo día»:** no se muestra. La hora de la venta es la hora en que se captura, así que siempre daría 100 % y sería un dato inventado. Para medirla habría que capturar la hora real de la venta (está en TASKS).

**D22. La sugerencia siempre es válida (revisión 11-dic).** Antes, si el piso rentable no cabía bajo el techo, no había sugerencia y la usuaria terminaba con precios incoherentes (sérum 309/349). Ahora el motor sube lo justo, con tope en el precio de nuevo, y siempre cumple publicado ≥ piso ≥ costo + ganancia mínima. Si ni así alcanza, no sugiere (`SIN_MARGEN_POSIBLE`).

**D23. Pérdida nunca en silencio.** Vender sin precio aprobado está bloqueado. Debajo del piso y con pérdida son dos confirmaciones distintas, y la pantalla dice «Perdiste $X» en rojo (nunca «Ganaste $-X»).

**D24. Más caro que nuevo con evidencia estructurada.** Texto libre suelto no basta: motivo, fuente, fecha reciente (≤ 30 días) y explicación, auditados.

**D25. El CRM avanza con Reventa.** Cada interesado con contacto tiene una oportunidad «Reventa: producto» en el embudo principal: preguntó → Contactado, ofreció → Calificado, apartó → Propuesta, compró → Ganado, no compró → Perdido; deshacer la venta la regresa a Propuesta (y al contacto, si no tiene otra ganada). Las tareas (oferta escalada, cobrar y entregar el apartado) se ligan al contacto y a la oportunidad y se cierran solas al resolverse. Las notas no se repiten (misma nota en 12 h) y nunca llevan costo, piso ni ganancia. Si el CRM falla, Reventa sigue (try/catch).

**D26. Confirmaciones en pantalla, no ventanas del navegador.** `window.confirm`/`prompt` no aparecen en algunos navegadores dentro de apps (por eso «Borrar producto» parecía no hacer nada). Todas las acciones peligrosas confirman dentro de la página y muestran el resultado. Pausar, merma y borrar se ocultan en productos sin piezas.

**D27. Fechas en America/Monterrey.** Todas las fechas de Reventa usan `fmtDateTime`/`fmtDate` de `labels.ts` con zona fija; las notas del contacto usan la zona de la organización.

**D28. Subida de fotos detrás del proxy (ronda 2).** La ruta comparaba el Origin del navegador (`https://apptest.reymen.mx`) contra `request.url`, que detrás del proxy trae el host interno: todo respondía 403 («No se pudo subir la foto»). Ahora `isSameOriginRequest` (src/lib/same-origin.ts) acepta el host público (`X-Forwarded-Host`/`Host`), el interno y `AUTH_URL`/`NEXTAUTH_URL`; otro sitio o sin Origin sigue en 403. Las rutas de fotos de Taller (`src/app/api/workshop/...`) usan la misma comparación vieja y no se tocaron en esta ronda.

**D29. Vista previa con `blob:` en la CSP.** `img-src` no permitía `blob:`, así que el navegador bloqueaba la vista previa local (el «recuadro vacío») y la reducción de fotos de respaldo con `<img>`. Se agregó solo a `img-src`.

**D30. La descripción nunca se cuelga ni falla.** La IA tiene tope de 8 s; después se usa la plantilla local. El validador ignora los números del propio nombre del producto (año, modelo), que antes bloqueaban la plantilla («PRUEBA 2026-12-11 … Nolita 19»). Si ninguna redacción pasa, queda «nombre + precio». La plantilla ya no usa género.

**D31. Evidencia de sobreprecio con reglas compartidas.** `src/lib/resale/evidence.ts` (puro) valida fuente identificable (enlace con dominio real o nombre de tienda), explicación no repetitiva (≥ 3 palabras distintas) y fecha real de los últimos 30 días, igual en pantalla y en servidor.

**D32. Estados alineados.** El contacto del CRM toma el estado de su oportunidad más avanzada (también al regresar: liberar → Contactado). Las tareas de Reventa se reabren en vez de duplicarse. La nota se omite solo si repite la última nota del contacto. Deshacer una venta ya marcada vendida en Marketplace pide «Reactiva en Marketplace». Inicio cuenta solo ofertas de interesados activos. Un producto sin piezas no acepta interesados, precio, enlace ni descripción nuevos (pantalla y servidor). En el CRM, el tipo de tarea genérico se llama «Tarea» (antes «Pendiente», que confundía con tareas completadas) y las completadas dicen «Completada». Fechas del contacto en la zona de la organización.

**D33. «Ver contacto» nunca abre un 404 (ronda 3).** La fusión de contactos del CRM movía notas, oportunidades y conversaciones, pero no tareas ni lo de Reventa (interesados, apartados, ventas): quedaban apuntando al contacto borrado. `mergeLeads` ahora los mueve, y `healInquiryLeads` repara los vínculos viejos al abrir la ficha: fusionado → el contacto que se conservó (por la auditoría `lead.merge`); borrado → se vuelve a ligar o crear con su nombre y teléfono.

**D34. Portada siempre presente.** Al borrar la portada, la siguiente foto toma su lugar; una foto nueva es portada si no hay otra. La migración `20261220090000_resale_round3_data_fix` repara productos sin portada, marca para reactivar publicaciones «vendidas» de productos con piezas libres y cancela tareas de cobro duplicadas. Interesados y Ventas muestran la miniatura del producto.

**D35. Descripción guardada.** Nueva columna `ResaleProduct.listingDescription` (migración `20261220090100_resale_listing_description`). La primera descripción del alta se guarda sola; las siguientes esperan «Usar esta». También se puede editar y guardar a mano. Siempre pasa por el validador y, si el precio cambia y el texto trae el viejo, se marca desactualizada.

**D36. Respuestas sugeridas que no se pierden.** La última respuesta de cada interesado se lee del servidor (ya no se borra al recargar). Se oculta si después cambió el estado (liberar, vender, deshacer). En una oferta debajo del piso es una contraoferta de la escalera aprobada (p. ej. $2,949), sin piso ni costo.

**D37. Transición inversa.** Liberar un apartado o deshacer una venta regresa al interesado a donde estaba antes del apartado: si había ofrecido, «Calificado»; si solo preguntó, «Contactado» (antes deshacer dejaba «Propuesta»). La tarea de cobro de un apartado convertido en venta deshecha se cancela con la explicación. Al agotarse un producto, los demás interesados se cierran («se vendió a otra persona», etapa «Perdido») y se reabren si se deshace esa venta.

**D38. Producto sin piezas = historial.** Sin apartar, sin interesados nuevos, sin cambiar precio, sin descripción ni enlace nuevos, sin agregar ni borrar fotos; los interesados que queden se ven sin botones.

**D39. Formularios a la vista.** «Ya se vendió», «Apartar», el resultado de la venta y las confirmaciones de borrar o descontar se desplazan solas a la vista.

**D40. Una persona = un interesado por producto (ronda 4).** `createInquiry` reutiliza la fila existente del mismo producto y el mismo contacto (o el mismo nombre si no hay CRM); si estaba «no compró» o «compró», la reactiva. Un candado por teléfono (o nombre) cubre desde la búsqueda del contacto, así dos toques seguidos no crean dos contactos ni dos filas. Así hay una sola oportunidad por producto y contacto. Los duplicados viejos se juntan al abrir la ficha (`mergeDuplicateInquiries`): ofertas, apartados, ventas y respuestas pasan a una fila, la oportunidad repetida se borra y sus tareas pasan a la que queda.

**D41. Apartar siempre confirma.** «Apartar» y «Apartar para esta persona» abren la misma confirmación (`HoldForm`): para quién (se puede elegir a alguien que ya preguntó y se precargan nombre y teléfono), precio acordado obligatorio (propone su oferta si es aceptable; si no, el publicado, con aviso), horas, hasta cuándo y «sin anticipo» (Reymen todavía no registra anticipos, spec §13). Debajo del piso no deja confirmar y el servidor también lo rechaza.

**D42. CRM viejo reconciliado.** `reconcileInquiryCrm` compara cada interesado con su oportunidad y corrige la etapa (también un «apartado» sin apartado activo). Corre al abrir la ficha del producto y la pestaña Interesados.

**D43. Palabras del menú.** «CRM» y «Dashboard» son nombres del menú de toda la plataforma: no se renombraron para todos; se explican en «Cómo usar». «OWNER» solo aparece cuando un administrador entra «como» la usuaria (barra ámbar); ella no lo ve. Dentro de Reventa se dice «tus contactos», «precio en tienda» y «Perderías $X».

**D44. Identidad en la base (ronda 5).** `ResaleInquiry.contactPhoneKey` guarda el teléfono normalizado y un índice único parcial (`organizationId`, `productId`, `contactPhoneKey`) impide dos filas de la misma persona en el mismo producto, aunque fallara la lógica de la app. `createInquiry` busca por teléfono, luego por contacto y luego por nombre; si la base rechaza un duplicado (carrera), devuelve la fila existente. La respuesta trae `reused` y la pantalla dice «Ya estaba registrada». Antes de crear una oportunidad se reutiliza la abierta de Reventa del mismo contacto y producto. La migración `20261221090000_resale_inquiry_identity` llena la llave en una fila por persona y producto; las repetidas viejas se juntan al abrir la ficha.

**D45. Anticipo y apartado debajo del piso con confirmación.** `ResaleReservation.depositMxn` guarda el anticipo (no puede pasar del precio acordado). Apartar debajo del piso ya no se bloquea: pide una confirmación explícita (casilla roja) y queda en la auditoría (`belowFloor`). La nota del contacto y la tarea dicen precio acordado y anticipo; al vender desde el apartado se recuerda cuánto ya dejó.

**D46. «Copiado ✓».** Los botones de copiar cambian unos segundos a «Copiado ✓» además del aviso.

**D47. Limpieza única en la base, no al abrir fichas (ronda 6).** La migración `20261222090000_resale_inquiry_backfill` junta una sola vez, en TODOS los productos, las interesadas repetidas: primero por teléfono normalizado (el de la fila o el de su contacto) y luego por contacto del CRM. Conserva la fila con apartado activo o la más reciente; ofertas, apartados, ventas y respuestas pasan a ella; la oportunidad de Reventa repetida se borra y sus tareas pasan a la que queda; el estado se recalcula (apartado activo > compró > no compró si todas lo eran > ofreció > preguntó). Cada junta deja auditoría `resale.inquiry.merge_duplicates` con `source: migration_20261222090000`. Después llena el teléfono normalizado que falte, corrige «apartado» sin apartado activo, borra oportunidades de Reventa repetidas que ya no siguen a nadie (misma persona y mismo producto que una vigente), pone cada oportunidad en la etapa de su estado real dentro de su embudo y alinea el estado del contacto. Juntar al abrir la ficha (`mergeDuplicateInquiries`) queda solo como red de seguridad, también con auditoría.

**D48. Una oportunidad por interesada en la base.** Índice único parcial `ResaleInquiry_opportunityId_key` (`opportunityId` no nulo): dos interesadas no pueden seguir la misma oportunidad. Junto con el índice de teléfono (D44), la base garantiza una interesada y una oportunidad por negocio + producto + persona. Una oportunidad abierta solo se reutiliza si ninguna otra interesada la usa. No se agregó un índice por contacto (`leadId`): fusionar contactos en el CRM movería dos interesadas al mismo contacto y fallaría; esos casos (sin teléfono) los junta la red de seguridad.

**D49. Precio estable al deshacer.** Deshacer una venta nunca toca el precio aprobado (pruebas). Lo que se veía como «Precio por confirmar $4,499» era la sugerencia del sistema en el formulario de cambio: ahora la sección de precio se reinicia a «Precio aprobado» al deshacer o vender, «Cambiar precio» parte del precio aprobado y dice «Tu precio aprobado sigue siendo $X», y la sugerencia se rotula «Sugerencia del sistema». El precio intermedio que ella no escribió se recalcula solo; uno viejo fuera de rango ya no bloquea y, si ella escribe uno inválido, se explica entre qué montos debe quedar (también en el error del servidor).

**D50. «Estado actual» en la ficha del contacto.** Arriba del Resumen, «Reventa: estado actual» por producto, calculado de los datos vigentes (apartado activo con precio acordado y anticipo; «Compró el … en $X»; «No compró · se vendió a otra persona»; «Ofreció $X»; «Preguntó»). Las notas son historial: su ayuda lo dice. Nunca muestra costo, piso ni ganancia.

**D51. Palabras del CRM para quien usa Reventa.** Revisa D43: en negocios con Reventa (en español) el menú dice «Clientes (CRM)» y «Resumen (Dashboard)», y el Dashboard, las pestañas del CRM y la ficha del contacto traen «¿Qué significan estas palabras?» (CRM, Contactos/Leads, Oportunidad, etapas Contactado/Calificado/Propuesta/Ganado/Perdido). Los demás negocios no cambian.

**D52. Textos.** Las horas ya terminan en «a.m.»/«p.m.», así que notas, tareas y respuestas cierran la oración sin duplicar el punto (`endSentence`). Las palabras repetidas seguidas se quitan de descripciones y títulos (`collapseRepeatedWords`); la migración corrige las descripciones guardadas, «m..» en notas, tareas y respuestas, y «Liberado por la usuaria» → «lo liberaste tú porque no vino». El alta explica por qué «Continuar» está apagado (costo vacío, con letras, negativo o cero; ganancia mínima negativa; precio en tienda inválido).

**D54. Piso automático (ronda 8).** El piso es costo + gastos + ganancia mínima (la de la pieza o la general). En el alta («Poner mi precio») y en «Cambiar precio» se precarga y se ve en vivo con su desglose y un botón «Usar $X». Bajarlo exige una casilla roja explícita; el servidor también lo exige (`belowMinProfitConfirmed`) y queda en `brokenRules`. Al editar costo, gastos o ganancia mínima en «Corregir datos» se ve el piso nuevo en vivo y, al guardar, el precio aprobado se ajusta solo (nuevo registro de precio con motivo «Piso recalculado» y auditoría `resale.price.floor_recalc`): si el piso era el automático, pasa al nuevo; si quedó debajo, sube; uno puesto más alto a propósito se respeta. Si el piso nuevo quedaría arriba del precio publicado, no se cambia y se avisa.

**D55. Respuestas a ofertas etiquetadas.** Cada respuesta guarda su tipo (`ResaleSuggestedReply.kind`, migración `20261223090000_resale_reply_kind`) y la pantalla la etiqueta: Aceptar / Contraofertar / Rechazar, con una línea de qué hace y la primera marcada «recomendada». Oferta en o arriba del piso: Aceptar (principal) y, si hay un escalón más alto, Contraofertar; nunca un rechazo. Debajo del piso: Contraofertar (principal) y Rechazar con el precio publicado; nunca Aceptar. Al recargar solo se muestran las respuestas de la última oferta.

**D56. Venta ligada a la compradora.** «Ya se vendió» pregunta «¿Quién lo compró?» (las interesadas o «Otra persona») cuando hay interesadas; es obligatorio. Al elegirla se precarga su oferta si alcanza el piso (si no, el publicado con aviso) y la venta queda ligada (contacto, oportunidad «Ganado»). Si la venta agota el producto, avisa quiénes quedarán como «No compró». En la tarjeta de cada interesada, «Ya me lo compró» abre la venta con ella elegida.

**D57. Borrar en «Más acciones».** Pausar, merma y borrar salen de «Corregir datos» a «Más acciones». La confirmación dice que no se puede deshacer desde la app, cuántas interesadas pasan a «No compró» y que su oportunidad pasa a «Perdido»; los contactos y las ventas se quedan. El servidor ya hace eso al borrar (nota en el contacto).

**D58. Historial del CRM completo.** Las oportunidades que crea Reventa y cada cambio de etapa (también al regresar: liberar, deshacer) quedan en la auditoría (`opportunity.create`, `opportunity.stage_change` con `via: reventa`) y salen en el historial del contacto; el regreso de estado del contacto también (`lead.status_change`).

**D59. Más palabras del CRM.** En negocios con Reventa: pestaña «Mensajes (Inbox)», botón «Agregar contacto» (en vez de «Nuevo lead») y el glosario explica Inbox, Nuevo lead, Score AI y Pipeline/Seguimiento.

**D60. Cierre ronda 9.** (1) Miniaturas de listas: sin carga diferida (en el iPhone, dentro de un área con scroll, podía no cargar nunca), respaldo a la foto completa y luego al ícono si falla, y miniaturas guardadas en memoria del servidor (las listas piden muchas a la vez); si sharp no puede reducir, se manda la foto completa. (2) Venta: si solo una interesada tiene una oferta que alcanza el piso, se elige sola con su oferta; si hay varias o ninguna con oferta, el precio no aparece hasta tocar quién lo compró o «Venta sin compradora registrada». Canal y forma de pago seleccionados se ven rellenos con palomita. (3) Alta: aviso de posible duplicado si ya hay un producto con el mismo nombre (sin importar mayúsculas ni espacios de más), con enlace y «Es otra pieza: seguir». (4) Si se pierde o daña la última pieza el producto dice «Perdido / dañado» (estado `MERMA`), no «Vendido»; al sumar piezas se recalcula; la migración `20261224090000_resale_lost_status` corrige los existentes. (5) «Atrás» desde «Poner mi precio» sin precio de tienda regresa al precio de tienda (antes, paso en blanco). Nombres con espacios: ver D53 (sigue sin reproducirse; también probado en Android y en el formulario de Interesados).

**D61. Ronda 10.** (1) Alta: «Atrás» y volver por «Omitir: pongo mi precio» conserva el precio y el piso capturados (antes se borraban). En «Poner mi precio» se puede cambiar la ganancia mínima: el piso automático y «En lo menos que aceptas ganas $X» se mueven en vivo, y al guardar se actualiza la pieza antes de aprobar. (2) Respuestas: una sola principal a la vista («te conviene»); las demás plegadas en «Otra opción» con explicación (p. ej. contraofertar cuando la oferta ya alcanza: «Su oferta ya te deja ganancia; si regateas, puede irse»). En «Aceptar» se ve «Si aceptas, ganas $X» (solo ella; no va en el mensaje). (3) Venta: el canal es el de la interesada (o el del apartado), no «Mercado físico» por defecto; si la compradora se eligió sola, se explica por qué y se puede cambiar. (4) Marketplace: el texto guardado incluye también la descripción propia de «Corregir datos» si no está ya. (5) Miniatura real en Ventas comprobada en e2e.

**D53. Nombre con espacios en el apartado genérico.** No se reprodujo: escribiendo tecla por tecla en el celular emulado y por el servidor, «PRUEBA R6 Lucía Fernández» se guarda igual en apartado, tarea, interesada y contacto (prueba de integración y e2e). Ningún código quita espacios del nombre. Se pidió en TEST la consulta de esas filas para ver dónde se perdieron.

