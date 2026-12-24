# Aceptación final — Reymen Reventa (prompt maestro de cierre, 15-dic-2026)

**Veredicto: SUPERVISADO.** No «lista sola». En local (base de pruebas + navegador de celular emulado) pasan todas las filas bloqueantes de dinero y clienta con pruebas automáticas. Faltan dos cosas: correr la aceptación D en TEST (`apptest.reymen.mx`), que desde la sesión de Claude no es accesible, y probar en un iPhone real lo que depende del dispositivo. Esas filas están marcadas **NO PROBADO**.

Leyenda: **PASA** = probado con prueba automática (archivo indicado) · **PASA (revisión)** = revisado en código, sin prueba dedicada · **NO PROBADO** = falta evidencia · **FALTA** = no existe o no está completo.

Archivos de prueba:
- `src/lib/resale/acceptance-final.integration.test.ts` (AF): servicios reales sobre Postgres.
- `e2e/resale.spec.ts` (E2E): Chromium con viewport de iPhone 13.
- `src/lib/resale/review-dec11.integration.test.ts` (R): rondas 1 a 11.
- `src/actions/leads-rename.test.ts` (LR).
- `src/app/api/resale/photos/[id]/route.test.ts` (PH).

## Ronda 13 (15-dic-2026) — bloqueantes de la revisión en TEST

Archivos nuevos de prueba: el bloque «Ronda 13» de AF, `src/actions/resale-test-tools.test.ts` (TT) y el e2e «ronda 13».

| # | Fila | Estado | Evidencia |
|---|---|---|---|
| 1 | La pantalla ya está actualizada cuando sale el aviso | PASA (local) | `useFreshRefresh`: cada acción espera a que la pantalla termine de re-renderizar (`router.refresh` dentro de una transición) **antes** de mostrar el aviso. Se aplica en interesadas, Marketplace, fotos, precio, «Corregir datos», ventas, apartado, deshacer y dañada. E2E: al salir «Interesado agregado», la tarjeta ya está (límite de 1.5 s, sin recargar). Al salir «se descontó 1 pieza» y «regresó a tu inventario», el desglose ya cambió (1.5 s). |
| 2 | Oferta arriba del precio: una sola regla | PASA | Regla: **se acepta al precio publicado** en la respuesta, en «Si aceptas, ganas», en el precio que se precarga al apartar y en la venta. AF «oferta arriba del precio». E2E: oferta de $1,400 sobre $1,250 → «Está en $1,250…», no menciona $1,400, «ganas $550». |
| 3 | Antes de apartar no promete; después dice vencimiento y anticipo | PASA | Antes: «Te la puedo dejar en $X. Si te interesa, dime cuándo puedes pasar y la separamos.» (sin «es para ti» ni «te la aparto»; el validador sigue bloqueando promesas). Después: «Listo, queda apartada a tu nombre en $X hasta el …. Ya me dejaste $D de anticipo; me pagas $R cuando pases. Después de esa hora se libera.» Al liberar, vender o deshacer se vuelve a calcular con el estado nuevo. AF (texto exacto con regex), R y E2E «ronda 8». |
| 4 | Marketplace: «Ya la marqué vendida» existe, pide confirmación y se puede deshacer | PASA | El botón aparece cuando la publicación necesita actualizarse. Pide «¿Ya aparece como vendida en Facebook?» (Todavía no / Sí, ya). Después ofrece «Me equivoqué: todavía no la marco», que reabre el pendiente (`reopenListingReminder`, auditado). Si no hay publicación, la venta ya no promete ese paso. AF y E2E «ronda 13» (confirmación y «Todavía no» no cambia nada). |
| 5 | Duplicado con «Ver el que ya tengo» y «Cancelar» | PASA | En el paso del nombre y en el modal al guardar. E2E «ronda 11» (Cancelar no crea nada). |
| 6 | Búsqueda natural | PASA (local) | Se busca por palabras en cualquier orden, sin acentos ni mayúsculas, en nombre, marca, variante, clave RV, descripción y nombre/teléfono de quien preguntó (`matchesWords`). E2E: «19 bolsa», «BOLSA   nolita» y «ana prueba» encuentran «Bolsa Nolita 19»; «19 cartera» no. No se midió con cientos de productos (revisa hasta 2,000). |
| 7 | El formulario de interesada queda vacío | PASA | E2E: después de «Agregar interesado», nombre y teléfono quedan vacíos. El ejemplo del teléfono ahora dice «Ej. 81 1234 5678» para que no parezca un número capturado. |
| 8 | Piezas claras, dañada ≠ vendida, deshacer con auditoría | PASA | La ficha muestra «1 disponible · 1 apartada · 1 vendida de 3» y «… · 1 dañada o perdida de 3». La última pieza dañada dice «Perdido / dañado», no vendida. «¿Fue un error? Deshacer la última» la regresa (movimiento `MERMA_DESHECHA`, auditoría `resale.product.shrinkage_undo`, reabre interesadas). AF `undoShrinkage`. E2E: 3 → dañada → «2 disponibles · 1 dañada o perdida de 3» → deshacer → «3 disponibles de 3». |
| 9 | Apartado vencido en TEST y celular real | PASA (local) / NO PROBADO en iPhone real | Solo en TEST (`REYMEN_ENV=test`), la tarjeta del apartado tiene «Solo prueba: simular que se venció ya»: pone la hora de vencimiento en el pasado y corre el mismo proceso que el vencimiento real (auditado). Fuera de TEST la acción se rechaza. TT verifica ambos casos. El iPhone real sigue sin probarse. |
| 10 | Precio intermedio se recalcula | PASA | Si no lo escribes, se calcula a la mitad entre precio y piso (redondeado), se muestra «Se calcula solo: $X» y se vuelve a calcular al cambiar el precio. AF: pasos ["1270"] y ["1220"]. |
| P | Pulido: decimales, borrador sin foto, reportes | PASA / PASA (revisión) | Montos con centavos muestran 2 decimales; los enteros, ninguno (AF `fmtMoney`). El borrador retomado avisa «Vuelve a elegir la foto» con botón (revisión). Suite completa (reportes incluidos) en verde. |

## A. Bloqueantes conocidos

| # | Fila | Estado | Evidencia |
|---|---|---|---|
| A1 | Una sola descripción: alta → ficha → plantilla → copia → recarga | PASA | E2E «alta…»: la descripción escrita en el alta aparece en la ficha (`product-description`) y en el texto de Marketplace. AF «descripción capturada una vez»: dos generaciones, guardado y recarga la conservan. «Generar» no reemplaza sin «Usar esta». El texto de Marketplace está rotulado. |
| A2 | Modal duplicado: foto, nombre, RV, precio, piso, estado y piezas; Ver / Es otra pieza, crearla / Cancelar | PASA | E2E «ronda 11»: muestra «Precio $1,050 · piso $800», «Disponible · 1 pieza» y RV-E2E12. Cancelar no crea ID, el alta conserva lo capturado y sigue igual tras recargar. AF D2: comparación sin acentos ni mayúsculas, llave `createKey` contra doble toque y auditoría `resale.product.duplicate_confirmed`. |
| A3 | UI nunca vieja | PASA (local) | Las acciones refrescan todo `/portal`. «Corregir datos» se reinicia cuando cambia el producto y el servidor rechaza guardar una cantidad vieja (AF «no pisa una venta»). E2E: después de vender, Ventas e Inicio muestran la venta al navegar, sin recargar. El aviso de éxito sale después de que la acción del servidor respondió, y la pantalla actual ya viene re-renderizada en esa respuesta. |
| A4 | Espacios y acentos en nombre, descripción, Marketplace, notas y edición del contacto; texto largo envuelve | PASA | Un solo normalizador (`src/lib/text.ts`). R «ronda 11», AF, E2E (espacio de ancho cero → espacio normal). Edición del nombre del contacto nueva (LR, con auditoría `lead.rename` y aislamiento). Notas (LR). Los textos usan `whitespace-pre-wrap` y `overflow-wrap:anywhere`. |

## B. Riesgos

### Inventario y cantidades
| Fila | Estado | Evidencia |
|---|---|---|
| Varias piezas: apartar 1, vender 1, vender resto, deshacer cada venta | PASA | AF «varias piezas y dos interesadas»: 3 piezas → (3,1) → (2,1) → (0,0, AGOTADO) → deshacer las 3 → (3,0, DISPONIBLE). |
| Dos interesadas: una aparta o compra, la otra no queda «Compró» ni bloquea stock | PASA | AF: Beatriz VENDIDO y Ana APARTADO al mismo tiempo; nada se cierra mientras queden piezas. |
| Apartado vencido | PASA | AF «apartado vencido»: VENCIDO, pieza libre, tarea DONE, regresa a «ofreció» y la respuesta ya no dice «queda apartado». En TEST se puede simular con el botón «Solo prueba» (ronda 13). |
| Dañado/perdido/devuelto | PASA | AF «pieza perdida»: estado «Perdido / dañado», interesadas cerradas con motivo, Marketplace marcado y la pérdida se muestra aparte (`shrinkLoss`, «te queda $X»). La devolución (deshacer) restaura stock y dinero, y cancelar dos veces no duplica. |
| Gastos (envío/comisión) en piso y ganancia | PASA | AF D1: gasto $80 → piso $1,430 y ganancia $570. La ficha dice qué incluye la ganancia. |
| Precio cambia después de oferta o apartado | PASA | AF: lo acordado ($1,500) no cambia aunque el precio pase a $1,800. La tarjeta del apartado lo explica. |
| Fotos: sin foto, grande, varias, error y reintento | PASA | E2E (foto de 2.6 MP reducida a <1 MB, 3 fotos, falla → reintento, sin foto). |
| Fotos: HEIC real, borrosa, reemplazar | NO PROBADO / FALTA | HEIC depende del iPhone (Safari lo convierte al elegir la foto). No hay detección de foto borrosa. |
| Búsqueda y filtros con muchos productos | PASA (pocos) / NO PROBADO (muchos) | Búsqueda por palabras (ronda 13, E2E). No se midió con un catálogo realista. |

### Dinero y precios
| Fila | Estado | Evidencia |
|---|---|---|
| Montos inválidos (negativo, más de 2 decimales, enorme); decimales; ganancia mínima 0 | PASA | AF D1. El costo 0 se rechaza en el alta con una explicación. |
| Precio igual al piso; piso mayor que el precio; oferta igual al piso; oferta arriba del precio | PASA | AF y R (oferta ≥ piso → Aceptar; ≥ precio → aceptar al publicado). |
| Precio arriba del nuevo verificado solo con evidencia; variante dudosa = no verificado | PASA | AF y `pricing.test.ts` / R «más caro que nuevo». |
| La contraoferta nunca revela costo, piso ni ganancia | PASA | AF (sin $1,200 ni $950) y el validador. |
| Anticipo, saldo, «por cobrar», cancelar y deshacer | PASA | AF (por cobrar $1,600, anticipo $300; la tarjeta muestra «Falta cobrar»). |
| Pago en partes después de vender | FALTA (pulido) | El pago es «ya lo tengo» o «por cobrar»; no hay abonos. |
| Reportes de hoy y de la semana cuadran con ventas y cancelaciones | PASA | AF: el resumen es igual a la suma de las ventas confirmadas; las canceladas se restan. |
| «Cómo te va» (30 días) con pérdidas por merma | NO PROBADO | Inicio y Ventas ya restan la merma; el reporte de 30 días no la muestra todavía. |

### Interesadas, CRM y mensajes
| Fila | Estado | Evidencia |
|---|---|---|
| Teléfono en formatos `81…`, `+52 81…`, con guiones = un contacto | PASA | AF CRM. |
| Misma persona en dos productos: un contacto, dos oportunidades, estados independientes | PASA | AF CRM. |
| Nombre parecido con otro teléfono = otra persona | PASA | AF CRM. |
| Etapas, tareas, historial y estado actual consistentes | PASA | R (rondas 4–8) y AF «una tarea por apartado». |
| Las respuestas no afirman apartado, venta ni pago antes de tiempo; copiar copia lo visible | PASA | AF y R; E2E «Copiado ✓». |
| Tarea «marcar vendido» en Marketplace y reversa al deshacer | PASA | R ronda 2. |
| WhatsApp y enlaces sin envío automático | PASA (revisión) | Solo `tel:`, copiar y abrir Facebook; nada se envía solo. |

### UX de novata y móvil
| Fila | Estado | Evidencia |
|---|---|---|
| Flujo completo en celular emulado | PASA | E2E (iPhone 13). |
| Teclado que tapa la acción y barra inferior en un iPhone real | NO PROBADO | Necesita un dispositivo real. |
| Atrás/adelante conserva datos; recargar a mitad no pierde ni duplica | PASA | E2E «Atrás conserva $1,600» y «recargar → Continuar» con lo capturado. Al guardar se revisa duplicado y se usa la llave del alta. |
| Red caída, timeout y doble toque | PASA (parcial) | AF: doble toque simultáneo en apartado y venta → misma operación (antes el segundo toque decía «Ya no hay piezas»). El producto usa `createKey`. No se simuló una caída de red real. |
| Sesión expirada a mitad del alta o la venta | NO PROBADO | El borrador del alta queda en el teléfono; no se probó volver a entrar. |
| Palabras explicadas (CRM, Dashboard, Inbox, lead, pipeline, Score AI, OWNER, SKU/RV, oportunidad, etapa) | PASA | Glosario en CRM, Dashboard y contacto. «tenant» no aparece en pantalla. |
| Acciones peligrosas separadas y confirmadas | PASA | «Más acciones», casilla roja debajo del piso, pérdida, más caro que nuevo. |
| Ayuda en pantalla: precio, piso, ganancia, apartado, anticipo, Marketplace | PASA (revisión) | Textos de ayuda en la ficha, el apartado y Marketplace. |

### Seguridad, datos y producción
| Fila | Estado | Evidencia |
|---|---|---|
| Otra tienda no ve ni toca producto, interesada, contacto, ventas ni fotos | PASA | AF «Seguridad», PH (404 en foto y miniatura, no puede borrar), LR. |
| Restricciones únicas en la base | PASA (local) | Índices únicos: `ResaleInquiry_org_product_phone_key`, `ResaleInquiry_opportunityId_key`, `ResaleProduct_organizationId_createKey_key`, `ResaleSale_organizationId_idempotencyKey_key`, `ResaleReservation_organizationId_idempotencyKey_key`. Grupos duplicados = 0. Falta la consulta en TEST. |
| Backfill de duplicados | PASA (local) | Migración `20261222090000_resale_inquiry_backfill`, probada sobre datos sembrados. Falta la evidencia en TEST. |
| Auditoría de precio, override, apartado, venta, deshacer, borrado, merge, duplicado y renombrar | PASA | `resale.*`, `lead.rename`, `resale.product.duplicate_confirmed`. |
| Backup/restore y migración antes de producción; limpieza de datos PRUEBA | NO PROBADO | Bloqueante de producción (Reventa nunca ha estado en producción). |
| Logs sin secretos; errores en español sin stack | PASA (revisión) + prueba | `user-error.test.ts` (todos los mensajes traducidos); los `console.error` de Reventa son genéricos. |
| Rendimiento con catálogo realista | NO PROBADO | La miniatura queda en caché en el servidor; no se midió con cientos de productos. |

## D. Aceptación final en una corrida

| # | Estado local | En TEST |
|---|---|---|
| D1 Alta con foto, descripción una vez, dinero correcto, Atrás conserva | PASA (E2E + AF) | NO PROBADO |
| D2 Duplicado avisa con foto/precio/estado; Cancelar no crea ID | PASA (E2E + AF) | NO PROBADO |
| D3 Interesada con espacios; oferta baja y buena | PASA (AF + E2E) | NO PROBADO |
| D4 Apartado con anticipo, liberar, vencido, venta parcial/total, deshacer y devolución | PASA (AF) | NO PROBADO |
| D5 Dos interesadas y varias piezas | PASA (AF) | NO PROBADO |
| D6 Listas sin duplicados ni datos viejos, sin recargar | PASA (E2E + backfill) | NO PROBADO |
| D7 Reportes cuadran con ventas, cancelaciones y gastos | PASA (AF) | NO PROBADO |
| D8 Errores: sin precio, bajo piso, más caro que nuevo, monto inválido, doble toque | PASA (AF + R); la caída de red no se simuló | NO PROBADO |
| D9 Pruebas automáticas: dinero, duplicados, espacios, descripción, apartado/venta/deshacer, permisos | PASA | — |
| D10 Evidencia de restricciones únicas y backfill | PASA (local, arriba) | NO PROBADO |

Los IDs de los datos de prueba locales se borran al terminar cada prueba. Los IDs y el estado final en TEST salen de las consultas de `docs/reventa/HANDOFF.md`.

## Riesgos que quedan

**Bloqueantes de dinero o clienta (antes de dejarla sola):**
- Correr D1–D10 en TEST con Reynol y anotar los IDs.
- Probar en su iPhone real: teclado, foto HEIC y sesión expirada.

**Bloqueantes de producción:**
- Backup y restore probados.
- Correr las migraciones en una copia de producción.
- Plan de limpieza de los datos «PRUEBA/CIERRE» (solo en TEST).
- Prueba de rendimiento con un catálogo realista.

**Pulido:**
- Pago en partes después de vender.
- Detección de foto borrosa.
- Merma en el reporte de 30 días.

## Validación con la usuaria real (10 minutos, con Reynol al lado sin ayudar)

1. **Alta (2 min).** Agrega una bolsa con foto, descripción, costo $950 y ganancia $250. Confirma que el piso dice $1,200, aprueba el precio y toca «Atrás» una vez. *Pasa si* termina sola y el precio sigue.
2. **Duplicado (1 min).** Intenta dar de alta la misma bolsa otra vez. *Pasa si* ve el aviso con la foto y elige «Cancelar» o «Ver el que ya tengo».
3. **Interesada (2 min).** Agrega «Ana María» con teléfono. Ana ofrece $1,000 y luego $1,450. *Pasa si* copia la respuesta correcta en cada caso sin preguntar.
4. **Apartado (2 min).** Aparta para Ana a $1,450 con $300 de anticipo y luego libéralo («No vino»). *Pasa si* entiende «Falta cobrar» y la pieza vuelve a estar disponible.
5. **Venta (2 min).** Toca «Ya me lo compró» en la tarjeta de Ana y guarda. *Pasa si* ve «Ganaste $500» y en Inicio aparece la venta.
6. **Deshacer (1 min).** En el resultado de la venta, toca «Deshacer venta». *Pasa si* la pieza regresa y la ganancia de hoy baja.

Si se atora en algún paso, anota cuál y qué pantalla tenía. Ese es el siguiente arreglo.
