# Mensualidades: hallazgos en el código

Para Orca y quien corrija. Revisión del 19 de diciembre de 2026, solo lectura; **no se corrigió nada**. Los archivos de cobro son iguales en esta rama y en `origin/main`, así que aplican a lo que sale de `main`.

H1 a H4 se comprobaron con pruebas temporales, que no se subieron: ejecutaron el código real con la base y Stripe simulados. No sabemos si ya ocurrieron en producción; los pasos A5 y A7 de la [guía](MENSUALIDAD_GUIA.md) lo detectan.

## Errores que afectan cobros

### H1. Reemplazar el precio de un plan deja de registrar los pagos de quienes ya lo pagan (alto)

- **Dónde:** `src/lib/stripe.ts:32` solo reconoce el precio ligado **hoy**. `src/app/api/webhooks/stripe/route.ts:136` lanza «Unknown subscription price», y en `invoice.paid` eso pasa en la línea 96, **antes** de registrar el pago en la 105.
- **Qué pasa:** Stripe cobra, Reymen responde 500, la vigencia no avanza y a las 72 horas el cliente queda suspendido aunque pagó. Stripe reintenta hasta tres días; después, el evento se pierde si nadie lo reenvía.
- **Cuándo:** al cambiar o borrar el precio en Admin → Planes, al cambiar el monto de un plan (exige otro precio), o al ligar uno distinto del que estaba en `STRIPE_PRICE_<LLAVE>`, porque el del panel tapa a la variable.
- **Propuesta:** conservar los precios anteriores de cada plan y reconocerlos en `planForPriceId`. `PlanRevision.snapshot` ya guarda el `stripePriceId` de cada versión. Además, registrar el pago aunque no se reconozca el precio, con aviso a administración.
- **Mientras tanto:** la guía solo permite ligar donde no hay precio.

### H2. Quien pagó por adelantado a mano y luego contrata con tarjeta pierde esos días (medio)

- **Dónde:** `src/lib/billing.ts:91-92`. Con `periodEnd` de Stripe no se suma lo ya pagado. `src/actions/billing.ts:65` tampoco atrasa el primer cobro.
- **Ejemplo comprobado:** pagado hasta el 20 de enero; la primera factura cubre hasta el 1 de febrero; queda en 1 de febrero, no en 20.
- **Propuesta:** al crear el checkout, pasar `trial_end` con la fecha ya pagada, o avisar antes de contratar.

### H3. «Cambiar plan» en Admin no cambia lo que cobra Stripe (medio)

- **Dónde:** `src/actions/admin/clients.ts`, `changePlan`, llama a `syncCustomSubscription`. Para un cliente sin precio pactado devuelve `not_applicable` (`src/lib/stripe-contracts.ts`) y nadie lo ve.
- **Qué pasa:** el cliente cambia de módulos y límites, pero paga lo de antes. Después, el siguiente aviso de Stripe le regresa el plan anterior (`route.ts`, `applySubscriptionToOrg`).
- **Propuesta:** sincronizar también los precios de catálogo, o impedir el cambio y explicar por qué.

### H4. Es posible quedar con dos suscripciones cobrando (medio, poco probable)

- **Dónde:** `src/actions/billing.ts:52` revisa solo lo que ya está guardado. Dos páginas de pago abiertas a la vez pueden terminar en dos suscripciones. `route.ts:151` guarda la última, y `route.ts:91` ignora en silencio los pagos de la otra.
- **Propuesta:** cerrar las sesiones de pago abiertas antes de crear otra, y avisar a administración si llega un pago de una suscripción que no es la guardada.

### H5. Ligar un precio de catálogo puede cambiar el cobro de quien dejó de tener precio pactado (medio)

- **Dónde:** `src/lib/stripe-contracts.ts:27` y `:50`. El reloj revisa también a los clientes que **tuvieron** un precio pactado. Si su plan no tenía precio de Stripe, el cambio estaba detenido; al ligarlo, se aplica en la siguiente renovación.
- **Es lo que se diseñó** (`docs/COBRO.md`), pero ocurre sin que quien liga el precio lo sepa. La columna `dejo_pactado` del paso A5 los cuenta.
- Sale de leer el código; no se probó aparte.

### H6. Un plan base puede apagarle Talleres a Wolf (configuración, no error)

- **Dónde:** `src/lib/plan-entitlements.ts`. Al cambiar de plan, suspende los módulos contratados que el plan nuevo no incluye. El catálogo original no incluye `WORKSHOP` en ningún plan.
- Se conserva si el módulo se dio como excepción (`ADMIN_GRANTED`) sin la nota «Plan A la medida». El paso A9 muestra cómo está.
- También pasa si el dueño de Wolf contrata un plan desde su Configuración.

### H7. La copia de producción en TEST conserva los identificadores de Stripe (bajo)

- **Dónde:** `prisma/sanitize-test.ts` no toca `stripeCustomerId`, `stripeSubscriptionId` ni `StripeContractPrice`.
- Con una clave de prueba en TEST, esos clientes fallan al cobrar, pero no se toca nada real. Con una clave real sí habría riesgo; por eso la guía la comprueba en C1.

## Contradicciones encontradas

| Tema | Dice una cosa | Dice otra |
|---|---|---|
| Variable de Business | `STRIPE_PRICE_BUSINESS` (`.env.example`, pruebas) | `STRIPE_PRICE_ENTERPRISE` (`docs/HANDOFF.md:167`). El código ya no la lee: la llave del plan es `business` |
| Variable de Starter | El código acepta `STRIPE_PRICE_STARTER` | No está en `.env.example` ni en `docs/HANDOFF.md` |
| Precio de Business | $3,999 de lista (migración del catálogo), y muestra «Contratar» si se liga | El comentario de `src/components/portal/BillingActions.tsx` dice que no tiene precio fijo y se cotiza |
| Precios anteriores | 999 / 1,999 / 3,999 (migración y `src/lib/plans.test.ts`) | 299 / 699 como históricos (`docs/DOCUMENTACION_TECNICA.md:3292`) |
| Suspensión por falta de pago | 72 horas (`docs/COBRO.md` y el código) | «La mora no suspende por sí sola» (`docs/production/VENTA_SERVICIOS_INDEPENDIENTES_2026-11-04.md`) |
| Frecuencia del reloj de cobro | Cada 15 minutos (`docs/COBRO.md`) | «Una vez al día» (comentario de `src/app/api/cron/billing/route.ts`) |
| Precios reales en Stripe | Autorizado (`docs/workshop/DECISIONS.md`, 18 dic) | «No está en el alcance» (`docs/PROMPT_ORCA.md` de `claude/reventa-fase1`, 15 dic). Vale la más reciente |
| Mensualidad de Wolf | $1,999, tentativa (`reymen-talleres-spec.md`) | Es el precio de Professional, que no incluye Talleres |
| «Producción ya genera mensualidades» | Lo confirmó Reynol | El repositorio solo tiene evidencia de Stripe en TEST. Puede referirse a pagos registrados a mano; lo aclaran A3 y A6 |

## Cómo se comprobaron los comandos de la guía

Los de la base corrieron contra una base desechable en memoria con todas las migraciones de esta rama y datos ficticios. Los de Stripe, contra respuestas simuladas. **No probado:** el servidor, Stripe real y las pantallas del panel de Stripe.
