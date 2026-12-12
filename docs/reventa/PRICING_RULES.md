# Reglas de precio

El motor está en `src/lib/resale/pricing.ts`. Es una función pura, determinística, que trabaja con `Prisma.Decimal` y nunca con float. Separa cuatro responsabilidades:

1. **Identificación:** la usuaria confirma qué producto es.
2. **Evidencia:** la usuaria captura las fuentes; Reymen no busca solo.
3. **Cálculo:** `suggestPrice`.
4. **Aprobación humana:** `checkApproval`.

Solo después de esos pasos se comunica algo al cliente, y siempre pasa por `validator.ts`.

## Cálculo (`suggestPrice`)

- **Costo total** = `unitCost + extraCosts`.
- **Piso rentable** = costo total + ganancia mínima. La ganancia mínima es opcional y puede ser distinta por producto (la del producto manda sobre la general). Sin ninguna, el piso es el costo: nunca se sugiere vender con pérdida. Sin costo no hay sugerencia.
- **Precio sospechoso:** si el precio de nueva es menor a la mitad del costo, se marca `PRECIO_SOSPECHOSO`, la confianza baja a `BAJA` y no se sugiere precio (casi siempre es un error de captura, como «32» en vez de «3,200»).
- **Evidencia vigente:** 14 días para moda de marca y 30 para lo estable (configurable). La evidencia vencida se marca `EVIDENCIA_VENCIDA` y no se usa.
- **Evidencia equivalente:** se descarta la que tiene diferencias (`MAYOREO`, `OUTLET`, `PREVENTA`, `REPLICA`, `OTRA_VARIANTE`, `OTRO_ESTADO` o `ACCESORIOS_DISTINTOS`) y se marca `EVIDENCIA_NO_EQUIVALENTE`.
- **Precio de nueva:** es el menor precio vigente, incluido el envío, entre tienda oficial, retail, proveedor o usuaria, en estado nuevo. Un precio tachado solo se usa si no hay uno vigente.
- **Techo:** el menor entre el precio de nueva × el factor del estado, el máximo vendido en Marketplace en el mismo estado y el precio de nueva. Nunca queda por encima del precio de nueva.

  | Estado | Factor |
  |---|---|
  | Nuevo con etiqueta | 0.90 |
  | Nuevo sin etiqueta | 0.85 |
  | Usado excelente | 0.70 |
  | Usado bueno | 0.55 |
  | Con defecto o desconocido | Sin techo automático (lo decide una persona) |

- **Invariante (revisión 11-dic):** toda sugerencia cumple **publicado ≥ piso ≥ costo + gastos + ganancia mínima**, y el publicado nunca pasa del precio de nuevo. Lo cubre una prueba de propiedades en `pricing.test.ts`.
- **Si el piso rentable cabe bajo el techo:** publicado = `charmDown(techo)` (…49/…99 desde $1,000, …9 abajo) y piso = piso rentable.
- **Si no cabe** (`MARGEN_INSUFICIENTE`): se sube lo justo. Publicado = `charmUp(piso + holgura)`, holgura = máx($20, 3 % del piso), con tope en el precio de nuevo (o el techo si no hay precio de nuevo). Si con el tope ya no cabe el piso, publicado = piso. Así hay sugerencia de un toque («Usar este precio») y se avisa que puede tardar más en venderse.
- **Si ni el precio de nuevo alcanza** para la ganancia mínima: `SIN_MARGEN_POSIBLE`, sin sugerencia; la usuaria pone su precio o baja su ganancia mínima.
- Ejemplos: Coach (costo 2,750, nuevo 3,200, mínimo 150) → **$2,999 / $2,900**; sérum (costo 199, nuevo 349, mínimo 150) → **$349 / $349**.
- **Margen delgado:** se marca `MARGEN_DELGADO` cuando el costo total es ≥ 80 % del precio de nueva.
- **Escalón de regateo:** el punto medio entre publicado y piso, si hay al menos $20 de diferencia. Si la usuaria aprueba sin escalones, el backend arma la escalera (`ladderBetween`) para que una contraoferta nunca salte del publicado al piso.
- **Más caro que nuevo:** solo con evidencia estructurada: motivo (agotado en tienda, edición limitada, color/talla difícil, otro), dónde se comprobó (≥ 3 caracteres), fecha de los últimos 30 días y explicación (≥ 15 caracteres). Todo queda en el `AuditLog` y el motivo del precio dice «Más caro que nuevo — …».
- **Ventas:** sin precio aprobado no se registra venta. Debajo del piso exige `belowFloorConfirmed`; con pérdida (precio < costo + gastos) exige además `lossConfirmed`, y la pantalla lo dice en rojo («Perdiste $750»). La auditoría guarda `belowFloor` y `loss`.

### Confianza (spec §6.2)

| Nivel | Cuándo | Qué hace la interfaz |
|---|---|---|
| `ALTA` | Variante confirmada, techo calculado, fuente reconocida (tienda oficial o retail) o ≥ 2 vendidos equivalentes, y sin evidencia vencida | 🟢 «Precio revisado» |
| `MEDIA` | Hay sugerencia, pero la fuente es más débil (por ejemplo, solo el precio que informó la usuaria) | 🟡 «Precio por confirmar». Exige que la usuaria confirme explícitamente |
| `BAJA` | Las fuentes difieren más de 20 % | Sin sugerencia |
| `INSUFICIENTE` | Sin variante confirmada, sin techo o sin evidencia | «No encontré un precio seguro. ¿En cuánto la quieres vender?». El precio queda manual (`isManual`) |

## Aprobación (`checkApproval`)

| Regla | Efecto |
|---|---|
| Piso > publicado, o montos ≤ 0 | Bloquea siempre |
| Escalones fuera de rango o desordenados | Bloquea siempre |
| Publicado > precio de nueva | Bloquea, salvo con **escasez documentada** (dónde se comprobó) |
| Publicado > techo | Permitido; motivo opcional (`ARRIBA_DEL_TECHO`) |
| Piso < piso rentable | Permitido; motivo opcional (`PISO_SIN_GANANCIA_MINIMA`) |
| Sin evidencia, evidencia vencida o confianza MEDIA | Exige la casilla de confirmación |

Si se rompe una regla y no hay motivo, el historial guarda «Decisión de la vendedora». La interfaz ofrece motivos rápidos de un toque.

Cada aprobación crea un `ResaleApprovedPrice` nuevo y marca el anterior con `supersededAt`. En el `AuditLog` queda el precio anterior, el nuevo, el motivo y las reglas rotas. Si el precio publicado en Marketplace ya no coincide, la publicación se marca `needsManualUpdate`.

## Caso obligatorio: Coach Nolita 19

Datos: costo $2,750, precio de nueva informado por Reynol ≈ $3,200 y ganancia mínima de $149.

- **Techo:** 0.9 × 3,200 = **$2,880**.
- **Piso rentable:** 2,750 + 149 = **$2,899**, por encima del techo → `MARGEN_INSUFICIENTE` y `MARGEN_DELGADO`.
- **Sugerencia de un toque (desde la revisión 11-dic):** **$2,999 / $2,899**, escalón **$2,949**. Ganancias $249 y $149.
- **$3,899 se rechaza** salvo evidencia de escasez completa, porque supera el precio de nuevo.

La contradicción de la spec (techo de 90 % contra «$2,999 / $2,899 es razonable») quedó resuelta a favor de la sugerencia válida: se sube lo mínimo sin pasar del precio de nuevo (DECISIONS.md, D22).

## Validador de mensajes (`validator.ts`)

Revisa todo texto para un cliente: las respuestas sugeridas, las del agente y el texto libre de un modelo (`agentValidate`).

1. **Extrae los montos:** «$2,999», «2,999 pesos», «2 mil 900», «dos mil», «2.9k» o «$2,999.00». Un número de 1 o 2 dígitos sin «$» o «pesos» no se toma como dinero (puede ser una talla o una cantidad).
2. **Permite solo** el publicado, los escalones y la oferta del cliente cuando está entre el piso y el publicado. Cualquier otro monto se bloquea: `MONTO_NO_PERMITIDO`, o `MENCIONA_COSTO` / `MENCIONA_PISO` si coincide con esos valores.
3. **Bloquea palabras internas:** costo, piso, «lo menos que», ganancia, margen.
4. **Producto no disponible o sin precio aprobado:** se bloquea.
5. **Promesas:** bloquea «autenticidad garantizada», envío gratis, entrega inmediata, apartado sin vencimiento, «pago confirmado» y pedir códigos de verificación. Solo puede decir «queda apartada» si existe un apartado real con vencimiento.

Si la validación falla, el texto no se ofrece para copiar ni se devuelve para enviar. Se guarda como `BLOQUEADA` con sus motivos y, para el agente, se crea una tarea.

**Negociación (spec §6.6):** si la oferta queda debajo del piso, nunca se acepta. La respuesta es una contraoferta con el menor escalón, la oferta queda `ESCALADA` y se crea una tarea para la usuaria.
