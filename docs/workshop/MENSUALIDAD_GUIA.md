# Mensualidades: revisar producción, crear los precios y preparar a Wolf

Guía para Lance. Haz **un paso a la vez**: pega el comando, compara con «Debes ver» y manda lo que se pide antes de seguir.

Escrita el 19 de diciembre de 2026. Nadie ha ejecutado estos pasos en producción.

## Antes de empezar

- **Empieza por la Parte A.** Solo mira, no cambia nada. Lo que salga ahí decide si la Parte B hace falta.
- **No mandes** claves, correos, nombres de clientes ni códigos completos de Stripe (`price_…`, `cus_…`, `sub_…`). Los comandos de esta guía no los muestran.
- **⚠️ CONFIRMA CON ORCA ANTES** significa: para, avísale a Orca y espera su «sí» para ese paso.
- **No reemplaces nunca un precio de Stripe que ya esté ligado a un plan.** Hay un error conocido: los clientes que ya pagan con el precio anterior quedarían suspendidos aunque paguen. Solo se liga un precio donde el plan no tiene ninguno.
- **A Wolf no se le contrata nada** hasta que Reynol diga qué paga.

**Cómo pegar los comandos.** Entra al servidor por `ssh` como siempre. Cada comando es una sola línea, aunque en pantalla se vea en varias. Si pide contraseña, es la del servidor; no se ve mientras la escribes.

---

# Parte A. Revisar producción (solo lectura)

Cada consulta a la base va dentro de una transacción de solo lectura: aunque hubiera un error en el comando, la base rechaza cualquier cambio.

### Paso A1. Confirma los nombres

```bash
sudo docker ps --format '{{.Names}}' | grep -i reymen
```

**Debes ver**, entre otros, estos dos renglones:

```text
reymen-ai-ops-preview
reymen-ai-ops-preview-postgres
```

El nombre dice «preview», pero **es producción** (`app.reymen.mx`). Los que dicen `reymen-test` son de TEST.

**Pasa si…**
- *No aparece alguno de los dos:* para. No pruebes con otro nombre.

**Manda:** la lista completa.

### Paso A2. Qué versión corre

```bash
sudo git -c safe.directory='*' -C /home/emilianorm/reymen-ai-ops-preview log -1 --format='%h %cs'
```

**Debes ver:** un código corto y una fecha.

**Manda:** ese renglón.

### Paso A3. ¿Stripe está en modo real o de prueba?

```bash
sudo docker exec reymen-ai-ops-preview sh -c 'case "$STRIPE_SECRET_KEY" in sk_live_*|rk_live_*) echo "Stripe: REAL";; sk_test_*|rk_test_*) echo "Stripe: PRUEBA";; "") echo "Stripe: VACIO";; *) echo "Stripe: NO RECONOCIDO";; esac; if [ -n "$STRIPE_WEBHOOK_SECRET" ]; then echo "Avisos de Stripe: configurados"; else echo "Avisos de Stripe: VACIO"; fi; for p in STARTER PROFESSIONAL BUSINESS; do eval "v=\$STRIPE_PRICE_$p"; if [ -n "$v" ]; then echo "$p en el servidor: si"; else echo "$p en el servidor: no"; fi; done'
```

Solo dice qué tipo de clave hay. No la muestra.

**Debes ver:** cinco renglones. El primero debería decir `Stripe: REAL`.

**Pasa si…**
- *Dice `PRUEBA`:* para. Producción no está cobrando de verdad con tarjeta.
- *Dice `VACIO`:* las mensualidades de hoy se registran a mano. La Parte B no se puede hacer todavía.
- *Dice `NO RECONOCIDO`:* para.

**Manda:** los cinco renglones.

### Paso A4. Los planes

```bash
echo 'BEGIN TRANSACTION READ ONLY; SELECT p.key AS plan, p."priceMxn" AS precio, p."isActive" AS activo, CASE WHEN coalesce(p."stripePriceId", $$$$) = $$$$ THEN $$no$$ ELSE $$si$$ END AS ligado, p.version, count(o.id) AS clientes, count(o."stripeSubscriptionId") AS con_stripe, array_to_string(p.modules, $$, $$) AS modulos FROM "Plan" p LEFT JOIN "Organization" o ON o.plan = p.key GROUP BY p.id ORDER BY p."sortOrder"; ROLLBACK;' | sudo docker exec -i reymen-ai-ops-preview-postgres sh -c 'psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

**Debes ver:** una tabla con un renglón por plan. Los precios con los que nació el catálogo son `999.00`, `1999.00` y `3999.00`.

| Columna | Qué significa |
|---|---|
| `ligado` | Si el plan tiene un precio de Stripe en Admin → Planes |
| `clientes` | Cuántas empresas tienen ese plan |
| `con_stripe` | Cuántas de ellas tienen una suscripción en Stripe |

**Pasa si…**
- *Algún precio es distinto:* no lo corrijas. Puede ser un cambio que hizo Reynol.
- *Aparece un plan que no conoces:* anótalo, no lo toques.

**Manda:** la tabla.

### Paso A5. Cómo pagan hoy los clientes

```bash
echo 'BEGIN TRANSACTION READ ONLY; SELECT count(*) AS activas, count(*) FILTER (WHERE "billingPeriodEnd" IS NULL) AS sin_cobro, count(*) FILTER (WHERE "billingPeriodEnd" IS NOT NULL AND "stripeSubscriptionId" IS NULL) AS pago_manual, count(*) FILTER (WHERE "stripeSubscriptionStatus" IN ($$active$$, $$trialing$$, $$past_due$$)) AS con_stripe, count(*) FILTER (WHERE "customMonthlyPriceMxn" IS NOT NULL) AS precio_pactado, count(*) FILTER (WHERE "billingPeriodEnd" < now() - interval $$3 days$$) AS suspendidas, count(*) FILTER (WHERE "stripeSubscriptionStatus" = $$active$$ AND "billingPeriodEnd" < now()) AS revisar, count(*) FILTER (WHERE "customMonthlyPriceMxn" IS NULL AND "stripeSubscriptionId" IS NOT NULL AND EXISTS (SELECT 1 FROM "StripeContractPrice" c WHERE c."organizationId" = o.id)) AS dejo_pactado FROM "Organization" o WHERE "isActive"; ROLLBACK;' | sudo docker exec -i reymen-ai-ops-preview-postgres sh -c 'psql -X -q -x -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

**Debes ver:** ocho renglones con un número cada uno. No salen nombres.

**Pasa si…**
- *`revisar` es mayor que 0:* para. Hay clientes con suscripción activa en Stripe y con la fecha vencida en Reymen.
- *`dejo_pactado` es mayor que 0:* no sigas con la Parte B. Ligar un precio podría cambiar lo que pagan esos clientes.

**Manda:** los ocho renglones.

### Paso A6. Los pagos de los últimos 60 días

```bash
echo 'BEGIN TRANSACTION READ ONLY; SELECT method AS forma, count(*) AS pagos, max("createdAt")::date AS ultimo FROM "BillingPayment" WHERE "createdAt" > now() - interval $$60 days$$ GROUP BY 1 ORDER BY 1; ROLLBACK;' | sudo docker exec -i reymen-ai-ops-preview-postgres sh -c 'psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

**Debes ver:** un renglón por forma de pago. `STRIPE` es tarjeta; `TRANSFER`, `CASH` y `OTHER` se registraron a mano.

**Pasa si…**
- *Sale vacío:* en 60 días no se registró ningún pago. Mándalo igual; es importante saberlo.

**Manda:** la tabla.

### Paso A7. ¿Los precios y las suscripciones coinciden?

Solo hazlo si el paso A3 dijo `REAL`. Le **pregunta** a Stripe por cada precio y cada suscripción. No crea ni cambia nada.

```bash
echo 'BEGIN TRANSACTION READ ONLY; SELECT $$P$$, key, coalesce("stripePriceId", $$$$), ("priceMxn" * 100)::int FROM "Plan" UNION ALL SELECT $$C$$, $$$$, "stripePriceId", "amountCents" FROM "StripeContractPrice" UNION ALL SELECT $$S$$, plan, "stripeSubscriptionId", 0 FROM "Organization" WHERE "stripeSubscriptionId" IS NOT NULL; ROLLBACK;' | sudo docker exec -i reymen-ai-ops-preview-postgres sh -c 'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | sudo docker exec -i reymen-ai-ops-preview node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",async()=>{const k=process.env.STRIPE_SECRET_KEY;if(!k)return console.log("Stripe: VACIO");const get=async p=>{const r=await fetch("https://api.stripe.com/v1/"+p,{headers:{Authorization:"Bearer "+k}});return r.ok?r.json():{error:r.status}};const rows=t.trim().split("\n").filter(Boolean).map(l=>l.split("|"));const known={},total={};for(const [x,key,id,cents] of rows){if(x==="C")known[id]="a la medida";if(x!=="P")continue;const pid=id||process.env["STRIPE_PRICE_"+key.toUpperCase()];if(!pid){console.log("Plan "+key+": SIN PRECIO");continue}known[pid]=key;const p=await get("prices/"+pid);console.log("Plan "+key+": "+(p.error?"ERROR "+p.error:[p.livemode?"REAL":"PRUEBA",p.active?"activo":"ARCHIVADO",p.currency,p.recurring?p.recurring.interval:"UNICO",p.unit_amount===Number(cents)?"monto coincide":"MONTO DISTINTO"].join(" · ")))}for(const [x,,id] of rows){if(x!=="S")continue;const s=await get("subscriptions/"+id);const n=s.error?"ERROR "+s.error:s.status+" · "+(known[s.items.data[0].price.id]||"PRECIO DESCONOCIDO");total[n]=(total[n]||0)+1}for(const n in total)console.log("Suscripciones "+n+": "+total[n]);if(!Object.keys(total).length)console.log("Suscripciones: ninguna")})'
```

**Debes ver:** un renglón por plan y después el resumen de suscripciones. Un plan sano se ve así:

```text
Plan professional: REAL · activo · mxn · month · monto coincide
```

**Pasa si…**
- *Dice `SIN PRECIO`:* ese plan es candidato para la Parte B.
- *Dice `PRECIO DESCONOCIDO`:* **para y avisa de inmediato.** Los pagos de esos clientes no se están registrando.
- *Dice `MONTO DISTINTO`, `ARCHIVADO` o `PRUEBA`:* para. Nadie puede contratar ese plan hasta corregirlo.
- *Dice `ERROR 401`, `403` o `404`:* para. La clave no tiene permiso o el precio es de otra cuenta.

**Manda:** todo lo que salga.

### Paso A8. ¿La cuenta de Stripe está verificada?

```bash
sudo docker exec reymen-ai-ops-preview node -e 'fetch("https://api.stripe.com/v1/account",{headers:{Authorization:"Bearer "+process.env.STRIPE_SECRET_KEY}}).then(async r=>{if(!r.ok)return console.log("ERROR "+r.status);const a=await r.json();const s=v=>v?"si":"NO";console.log("Puede cobrar: "+s(a.charges_enabled));console.log("Puede depositar al banco: "+s(a.payouts_enabled));console.log("Datos enviados: "+s(a.details_submitted));const q=a.requirements||{};console.log("Pendientes ahora: "+(q.currently_due||[]).length+" · vencidos: "+(q.past_due||[]).length)})'
```

**Debes ver:** tres `si`, y `Pendientes ahora: 0 · vencidos: 0`. En ese caso **no hay que subir la INE**.

**Pasa si…**
- *Hay algún `NO` o un pendiente:* Reynol entra a Stripe → **Configuración → Empresa → Estado de la cuenta** (`https://dashboard.stripe.com/account/status`) y ve qué falta.
- *Dice `ERROR`:* que Reynol lo revise en esa misma página.

**Manda:** los cuatro datos escritos. **Nunca una captura de esa página:** muestra datos personales.

### Paso A9. Cómo está Wolf

```bash
echo 'BEGIN TRANSACTION READ ONLY; SELECT o.plan, o."customPlan" AS a_la_medida, o."customMonthlyPriceMxn" AS precio_pactado, o."billingPeriodEnd"::date AS pagado_hasta, o."stripeSubscriptionId" IS NOT NULL AS con_stripe, string_agg(m.module || $$ $$ || m.status || $$ $$ || m.source, $$ / $$ ORDER BY m.module) AS modulos FROM "Organization" o LEFT JOIN "OrganizationModule" m ON m."organizationId" = o.id WHERE o.slug = $$taller-wolf$$ GROUP BY o.id; ROLLBACK;' | sudo docker exec -i reymen-ai-ops-preview-postgres sh -c 'psql -X -q -x -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

**Debes ver:** seis renglones con el plan, el precio pactado (si hay) y los módulos de Wolf.

**Pasa si…**
- *Sale vacío:* en producción Wolf tiene otro nombre interno. Avísalo.
- *`con_stripe` dice `t`:* para. Wolf ya tendría una suscripción y nadie la ha autorizado.

**Manda:** los renglones.

## Qué sigue según lo que salió

| Lo que salió | Qué hacemos |
|---|---|
| Los tres planes `REAL · activo · monto coincide` | **No falta nada.** No hagas la Parte B |
| `Stripe: REAL` y algún plan `SIN PRECIO` | Parte B, solo para esos planes |
| `PRECIO DESCONOCIDO`, o `revisar` mayor que 0 | Alto. Primero se corrige lo de los clientes que ya pagan |
| `dejo_pactado` mayor que 0 | Alto. Orca revisa esos clientes antes de ligar |
| `Stripe: VACIO` o `PRUEBA` | Alto. Falta conectar Stripe real; es otra guía y la autoriza Reynol |

---

# Parte B. Crear los precios reales y ligarlos

Solo si la Parte A dijo `SIN PRECIO` y Orca dio el «sí».

**Montos.** Son los del catálogo del código (`prisma/migrations/20261107090000_plan_catalog/migration.sql`). **Reynol debe confirmarlos antes de crear nada:**

| Plan | Mensualidad |
|---|---|
| Starter | $999 MXN |
| Professional | $1,999 MXN |
| Business | $3,999 MXN |

Si en el paso A4 salió otro monto, manda ese: Reymen solo acepta el precio de Stripe si es **idéntico** al del plan.

**Pregunta para Reynol:** ¿esos montos ya incluyen IVA? Reymen no suma impuestos al cobrar: el cliente paga exactamente ese número.

### Qué pasa con los clientes de hoy al ligar un precio

| Cliente | Qué le pasa |
|---|---|
| Paga con transferencia o efectivo | Nada se le cobra solo. Verá el botón «Contratar» en su Configuración |
| No se le cobra todavía | Nada se le cobra. También verá el botón |
| Tiene precio pactado («A la medida») | No cambia. Conserva su precio |
| Ya paga con Stripe **ese mismo plan** | **Peligro.** Si se reemplaza su precio, sus pagos dejan de registrarse. Por eso solo se liga donde no hay ninguno |
| Dejó de tener precio pactado (`dejo_pactado`) | **Peligro.** El sistema le cambiaría el cobro en su siguiente renovación |

### Paso B1. Respaldo

**⚠️ CONFIRMA CON ORCA ANTES**

```bash
sudo /home/emilianorm/reymen-ai-ops-preview/deploy/backup.sh
```

**Debes ver:** `✓ Respaldo local:` y un archivo con fecha de hoy.

**Pasa si…**
- *Sale una `✗`:* para. Sin respaldo no seguimos.

**Cómo deshacerlo:** no cambia datos. Crea un archivo y, si el servidor lo tiene configurado, lo copia también al respaldo externo.

**Manda:** el renglón con la `✓`.

### Paso B2. Entra a Stripe en modo real

1. Entra a `https://dashboard.stripe.com`.
2. Si arriba aparece un entorno de prueba (sandbox), sal de él con el selector de cuenta.

**Debes ver:** la cuenta real de Reymen, sin letrero de entorno de prueba.

**Pasa si…**
- *No estás seguro de cuál es:* para. En el paso B4 un comando lo comprueba, pero es mejor no crear el precio en el lugar equivocado.

**Manda:** «Estoy en modo real». Sin captura.

### Paso B3. Crea el precio (un plan a la vez)

**⚠️ CONFIRMA CON ORCA ANTES**, en cada plan.

1. Abre **Más → Catálogo de productos**.
2. Busca si ya existe «Reymen» con el nombre del plan. **Si existe, no crees otro:** avísale a Orca.
3. **Agregar producto**.
4. Nombre: `Reymen Starter` (o el plan que toque).
5. Precio **recurrente**, tarifa fija, moneda **MXN**, cada **mes**.
6. Importe: el de la tabla, por ejemplo `999.00`.
7. Guarda.
8. Abre el precio que se creó y copia su código. Empieza con `price_`.

**Debes ver:** el producto con un solo precio mensual en MXN.

**Pasa si…**
- *El monto quedó mal:* no se corrige. Archívalo y crea otro.
- *Solo encuentras un código que empieza con `prod_`:* ese es el producto. Entra al precio.
- *Los menús se llaman distinto:* Stripe los mueve. Mándale a Orca una foto sin datos de clientes.

**Cómo deshacerlo:** en el menú ⋯ del precio, **Archivar precio**. Un precio que nadie contrató no cobra nada.

**Manda:** «Creado Starter». No mandes el código; lo vas a pegar en el paso B4.

### Paso B4. Comprueba el precio antes de ligarlo

Pega el comando. Te pedirá el código: pega el `price_…` y presiona Enter.

```bash
read -rp 'Codigo price_ : ' P; sudo docker exec -e P="$P" reymen-ai-ops-preview node -e 'fetch("https://api.stripe.com/v1/prices/"+encodeURIComponent(process.env.P.trim()),{headers:{Authorization:"Bearer "+process.env.STRIPE_SECRET_KEY}}).then(async r=>{if(!r.ok)return console.log("NO USAR: error "+r.status);const p=await r.json();const ok=p.livemode&&p.active&&p.currency==="mxn"&&p.recurring&&p.recurring.interval==="month"&&p.recurring.interval_count===1&&p.billing_scheme==="per_unit"&&!p.transform_quantity;console.log((ok?"CORRECTO":"NO USAR")+" · "+(p.livemode?"REAL":"PRUEBA")+" · $"+p.unit_amount/100+" "+p.currency+" · "+(p.recurring?"cada "+p.recurring.interval_count+" "+p.recurring.interval:"pago unico"))})'
```

Es solo una consulta.

**Debes ver:** `CORRECTO · REAL · $999 mxn · cada 1 month`, con el monto de ese plan.

**Pasa si…**
- *Dice `NO USAR`:* no lo ligues. Manda el renglón.
- *Dice `error 404`:* el precio es del modo de prueba o de otra cuenta.

**Manda:** el renglón.

### Paso B5. Liga el precio en Reymen

**⚠️ CONFIRMA CON ORCA ANTES**, en cada plan.

1. Entra a `https://app.reymen.mx` → **Admin → Planes**.
2. En ese plan, toca **Editar**.
3. Baja hasta **Precio de Stripe (opcional)**.
4. **Si el campo ya tiene algo, no lo cambies.** Cierra con **Cancelar** y avisa.
5. Si está vacío, pega el `price_…`.
6. **No cambies nada más:** ese formulario guarda todos sus campos.
7. Toca **Guardar**.

**Debes ver:** «Plan actualizado en todo el sistema».

A partir de ese momento, los dueños de empresas sin suscripción ven **Contratar Starter** en su Configuración. Nadie paga hasta que lo toca y pone su tarjeta.

**Pasa si…**
- *Cambiaste otra cosa sin querer y no has guardado:* **Cancelar**.
- *Ya guardaste:* no intentes arreglarlo de memoria. Avísale a Orca; el sistema conserva cómo estaba.

**Cómo deshacerlo:** Editar → borra el campo → Guardar. **Solo si todavía nadie contrató ese plan.** Si alguien ya lo contrató, borrarlo haría que sus pagos no se registren: avísale a Orca.

**Manda:** «Ligado Starter».

### Paso B6. Comprueba el resultado

1. Repite el paso **A7**.
2. Repite el paso **A5**.

**Debes ver:** el plan en `REAL · activo · mxn · month · monto coincide`. Ninguna suscripción en `PRECIO DESCONOCIDO`. Los números de A5, iguales a los de antes.

**No toques «Contratar» para probar.** En producción abre un cobro real.

**Pasa si…**
- *Aparece `PRECIO DESCONOCIDO`:* deshaz el paso B5 de ese plan y avisa.

**Manda:** los dos resultados. Con el «sí» de Orca, repite B3 a B6 con el siguiente plan.

### Paso B7. Revisa los avisos y el portal de pagos

Una sola vez, en Stripe en modo real. **Solo mira.**

1. Abre **Workbench → Webhooks**. Debe haber uno que apunte a `https://app.reymen.mx/api/webhooks/stripe`.
2. Ábrelo y comprueba que tenga estos seis eventos: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`.
3. En su pestaña de eventos, mira si hay alguno en **Error**.
4. Abre `https://dashboard.stripe.com/settings/billing/portal`. La opción para que el cliente **cambie de plan** debe estar apagada.

**Pasa si…**
- *Hay eventos en Error:* manda cuántos y el tipo. Se pueden reenviar hasta 15 días después, así que no lo dejes para luego.
- *No existe ese webhook, o le faltan eventos:* no lo crees. Avísale a Orca.
- *El portal pide guardar su configuración:* avísale a Orca antes de guardarla.

**Manda:** «Webhook con 6 eventos, 0 errores, cambio de plan apagado», o lo que hayas visto.

---

# Parte C. Wolf

**En producción no se hace nada** hasta tener las respuestas de Reynol.

## Lo que falta de Reynol

1. ¿Cuánto paga Wolf al mes? El documento del taller propone $1,999 MXN, pero dice «tentativa, a confirmar» (`docs/workshop/reymen-talleres-spec.md`).
2. ¿Ese monto incluye IVA?
3. ¿Qué día empieza a pagar?
4. ¿Paga con tarjeta, cada mes solo, o por transferencia?
5. ¿La implementación queda en $0? El mismo documento la propone exenta, como piloto familiar.
6. ¿Qué módulos incluye? Talleres, CRM, lealtad, agente de IA…
7. ¿Cuántos usuarios y qué límite de gasto de IA?

## Qué haríamos con cada opción

| Opción | Qué pasa | ¿Conviene? |
|---|---|---|
| **Plan base** (Starter, Professional o Business) | Wolf queda con los módulos de ese plan. En el catálogo original **ninguno incluye Reymen Talleres**, así que se le podría suspender | No, salvo que Reynol cree un plan que sí lo incluya |
| **«A la medida»** | Wolf tiene su propio precio, sus módulos y sus límites. Los cambios de precio de los otros planes no lo tocan | **Sí, es lo que recomendamos** |
| **Pago por transferencia** | Se fija la fecha y cada pago se registra a mano en Admin → Cliente → Suscripción | Sirve para empezar sin tarjeta. Alguien debe acordarse cada mes |

Aunque $1,999 sea también el precio de Professional, **no es lo mismo**: Professional no trae Talleres.

**Ojo:** mientras Wolf no sea «A la medida», su dueño puede ver el botón «Contratar Professional». Si lo toca y paga, Wolf cambia a ese plan. Avísenle que no lo use.

## Prueba con una empresa ficticia, en TEST

Todo en `https://apptest.reymen.mx`, donde Stripe ya está en modo de prueba.

### Paso C1. Comprueba que es TEST

```bash
sudo docker exec reymen-test-app sh -c 'case "$STRIPE_SECRET_KEY" in sk_test_*|rk_test_*) echo "Stripe: PRUEBA";; sk_live_*|rk_live_*) echo "Stripe: REAL";; *) echo "Stripe: VACIO";; esac'
```

**Debes ver:** `Stripe: PRUEBA`.

**Pasa si…**
- *Dice `REAL`:* **para y avisa.** TEST no debe tener la clave real.

**Manda:** el renglón.

### Paso C2. Crea la empresa ficticia

1. En apptest → **Admin → Clientes**, crea un cliente nuevo.
2. Nombre de empresa: `PRUEBA Wolf mensualidad`.
3. Nombre, correo y contraseña inventados. El correo, por ejemplo: `prueba-wolf@example.com`.
4. Plan: cualquiera; en el siguiente paso se reemplaza.

**Debes ver:** la empresa en la lista.

No uses la copia de Taller Wolf que hay en TEST: puede traer datos de Stripe de producción.

**Manda:** «Creada».

### Paso C3. Ponle «A la medida»

1. **Admin → Planes** → tarjeta **A la medida** → **Agregar cliente**.
2. Elige `PRUEBA Wolf mensualidad`.
3. Precio mensual pactado: `1999`. Es solo para la prueba.
4. Plan base: Professional.
5. Enciende **Reymen Talleres** y **CRM**.
6. Guarda.

**Debes ver:** «plan A la medida guardado», y la empresa en la tarjeta con $1,999.

**Manda:** captura de esa tarjeta.

### Paso C4. Contrata con la tarjeta de prueba

1. En una ventana privada, entra con el correo y la contraseña inventados.
2. **Configuración** → **Contratar mi plan personalizado**.
3. La página de pago debe decir **$1,999.00 MXN** al mes.
4. Tarjeta `4242 4242 4242 4242`, cualquier fecha futura y cualquier CVC.

**Debes ver:** de regreso en Configuración, «Al corriente» y «Pagada hasta» un mes después. El módulo de Talleres abre.

**Pasa si…**
- *Pide otro monto:* no pagues. Manda captura.
- *Pagó, pero no dice «Al corriente»:* espera un minuto y recarga. Si sigue igual, el aviso de Stripe no llegó.

**Manda:** captura de Configuración.

### Paso C5. Cierra la prueba

1. En Stripe, **en el entorno de prueba**, abre Suscripciones y cancela la de esa empresa.

**Debes ver:** en Configuración, «Suscripción Stripe cancelada» y el acceso hasta la fecha pagada.

Con esto queda probado el camino de Wolf. Para producción haremos un paso a paso aparte, con las respuestas de Reynol.

---

# Cómo se dejó

| Cómo se dejó | ¿Lo cambias o lo dejas así? |
|---|---|
| Primero se revisa; los precios se crean solo en los planes que no tengan uno | ¿Así? |
| Un plan a la vez, empezando por Starter | ¿Así, o prefieres otro orden? |
| No se reemplaza ningún precio ligado hasta corregir el error de los pagos que no se registran | ¿Así? Recomendamos no cambiarlo |
| Los clientes que pagan por transferencia siguen igual. Si alguno quiere pasar a tarjeta, que contrate el día que vence: si lo hace antes, pierde los días que ya pagó | ¿Así? |
| Wolf se prepara como «A la medida», y por ahora solo con una empresa ficticia en TEST | ¿Así, o prefieres un plan «Talleres» para venderlo a otros talleres? |
| El cliente no puede cambiar de plan desde el portal de Stripe | ¿Así? |

**Los precios, el IVA y la contratación de Wolf los decide Reynol.**

---

## Páginas de Stripe consultadas (19 de diciembre de 2026)

- Productos y precios: <https://docs.stripe.com/products-prices/manage-prices>
- Claves y modos: <https://docs.stripe.com/keys>, <https://docs.stripe.com/sandboxes>
- Avisos (webhooks): <https://docs.stripe.com/webhooks>
- Portal de pagos: <https://docs.stripe.com/customer-management/configure-portal>, <https://docs.stripe.com/customer-management/integrate-customer-portal>
- Estado de la cuenta: <https://docs.stripe.com/acceptable-verification-documents>
- Cancelar: <https://docs.stripe.com/billing/subscriptions/cancel>

La documentación no dice en qué parte exacta de la pantalla se copia el código `price_…`, ni si el portal exige guardar su configuración en modo real antes de usarlo. Por eso esos dos pasos dicen qué hacer si no coincide.

Los errores y las contradicciones encontradas están en [MENSUALIDAD_HALLAZGOS.md](MENSUALIDAD_HALLAZGOS.md).
