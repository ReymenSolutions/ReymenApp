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

- **Publicado sugerido:** `charmDown(techo)`, que redondea hacia abajo a …49 o …99 desde $1,000, y a …9 por debajo de eso. Nunca sube el precio.
- **Piso sugerido:** el piso rentable, siempre que quepa debajo del publicado. Si el piso rentable queda por encima del techo, se marca `MARGEN_INSUFICIENTE` y no se sugiere piso: **no se infla el precio para forzar la ganancia**.
- **Margen delgado:** se marca `MARGEN_DELGADO` cuando el costo total es ≥ 80 % del precio de nueva.
- **Escalón de regateo:** el punto medio entre publicado y piso, si hay al menos $20 de diferencia.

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

- **Techo:** 0.9 × 3,200 = **$2,880**. El publicado sugerido es **$2,849**.
- **Piso rentable:** 2,750 + 149 = **$2,899**, que queda por encima del techo. Se marcan `MARGEN_INSUFICIENTE` y `MARGEN_DELGADO`, y no hay piso sugerido.
- **$3,899 se rechaza** aunque haya motivo, porque supera el precio de nueva (`ARRIBA_DEL_PRECIO_NUEVO`).
- **$2,999 / $2,899** se aprueba solo con motivo escrito (`ARRIBA_DEL_TECHO`) y con confirmación (la confianza es MEDIA, porque la fuente es la usuaria). Las ganancias son $249 y $149, y el escalón es **$2,949**.

**Contradicción reportada:** la spec dice que $2,999 / $2,899 es «una salida razonable», pero su propio factor de 90 % da un techo de $2,880. Se resolvió así: el motor sugiere dentro del techo, y la persona puede aprobar $2,999 / $2,899 con motivo, ya que sigue por debajo del precio de nueva. Pendiente de que Reynol lo confirme (DECISIONS.md, D3).

## Validador de mensajes (`validator.ts`)

Revisa todo texto para un cliente: las respuestas sugeridas, las del agente y el texto libre de un modelo (`agentValidate`).

1. **Extrae los montos:** «$2,999», «2,999 pesos», «2 mil 900», «dos mil», «2.9k» o «$2,999.00». Un número de 1 o 2 dígitos sin «$» o «pesos» no se toma como dinero (puede ser una talla o una cantidad).
2. **Permite solo** el publicado, los escalones y la oferta del cliente cuando está entre el piso y el publicado. Cualquier otro monto se bloquea: `MONTO_NO_PERMITIDO`, o `MENCIONA_COSTO` / `MENCIONA_PISO` si coincide con esos valores.
3. **Bloquea palabras internas:** costo, piso, «lo menos que», ganancia, margen.
4. **Producto no disponible o sin precio aprobado:** se bloquea.
5. **Promesas:** bloquea «autenticidad garantizada», envío gratis, entrega inmediata, apartado sin vencimiento, «pago confirmado» y pedir códigos de verificación. Solo puede decir «queda apartada» si existe un apartado real con vencimiento.

Si la validación falla, el texto no se ofrece para copiar ni se devuelve para enviar. Se guarda como `BLOQUEADA` con sus motivos y, para el agente, se crea una tarea.

**Negociación (spec §6.6):** si la oferta queda debajo del piso, nunca se acepta. La respuesta es una contraoferta con el menor escalón, la oferta queda `ESCALADA` y se crea una tarea para la usuaria.
