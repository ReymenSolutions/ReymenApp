# Blueprints de n8n: recordatorios con consentimiento

Flujos genéricos que sirven para **cualquier negocio**: taller, clínica, restaurante, tienda, etc. Se importan en n8n (menú ⋯ → *Import from file*).

**Reparto de responsabilidades:**
- **El sistema origen** (ReymenApp u otro) decide *qué* recordar, *a quién* y *cuándo*. También guarda el consentimiento y el historial.
- **n8n** solo entrega el mensaje y devuelve un acuse.

| Archivo | Para qué |
|---|---|
| `01-recordatorio-entrante-webhook.json` | El origen llama a n8n con un recordatorio (o una lista) firmado. |
| `02-barrido-programado.json` | n8n pide los pendientes al origen una vez al día. Úsalo solo si el origen no puede llamar a n8n. |
| `03-baja-por-whatsapp.json` | Si el cliente responde «BAJA» o «STOP», se revoca su consentimiento en el origen y se le confirma la baja. |

Usa **01 o 02**, no ambos, para el mismo origen.

## Contrato del recordatorio

```json
{
  "idempotencyKey": "org_123:contact_456:rule_789:2027-06-01",
  "organization": { "id": "org_123", "timezone": "America/Monterrey" },
  "contact": {
    "id": "contact_456",
    "name": "Ana",
    "phone": "+52 81 1234 5678",
    "consent": { "channel": "whatsapp", "granted": true, "grantedAt": "2026-12-01T18:00:00Z" }
  },
  "channel": { "type": "whatsapp", "template": "recordatorio_servicio", "language": "es_MX", "params": ["Ana", "Revisión general"] },
  "reminder": { "ruleId": "rule_789", "dueAt": "2027-06-01" },
  "callbackUrl": "https://origen.example.com/api/automations/reminders/ack"
}
```

- También se acepta `{ "reminders": [ ... ] }` con varios.
- **`idempotencyKey`**: una por contacto, regla y fecha. n8n descarta una clave que ya procesó (nodo *Remove Duplicates*, «entre ejecuciones»). El origen **también** debe impedir duplicados.
- **Consentimiento**: se envía solo si `contact.consent.granted === true` y su canal coincide con `channel.type`. Si no, el acuse es `skipped`.
- **Plantilla**: fuera de la ventana de 24 h, WhatsApp exige una plantilla aprobada en Meta. `params` llena sus variables `{{1}}`, `{{2}}`…

## Firma

Las peticiones en ambos sentidos llevan dos cabeceras:
- `X-Timestamp`: segundos Unix;
- `X-Signature: sha256=<hex>`, que es `HMAC-SHA256(secreto, timestamp + "." + cuerpo_crudo)`.

n8n rechaza con **401** una firma inválida o más vieja que `REMINDERS_MAX_SKEW_SECONDS` (300 s por defecto). El origen debe validar el acuse del mismo modo.

Ejemplo para firmar en Node:

```js
const ts = Math.floor(Date.now() / 1000).toString();
const sig = "sha256=" + crypto.createHmac("sha256", secret).update(ts + "." + body).digest("hex");
```

## Acuse que recibe el origen (`callbackUrl`)

```json
{ "idempotencyKey": "…", "status": "sent | failed | skipped", "reason": null, "providerMessageId": "wamid…", "at": "2026-12-03T02:39:13Z" }
```

El origen marca el recordatorio según `status`. Un `failed` se puede reintentar con la **misma** `idempotencyKey` solo si en n8n se limpia el historial del nodo antiduplicados. Si no, usa una clave nueva, por ejemplo con el sufijo `:retry1`.

## Variables de entorno en n8n

| Variable | Uso |
|---|---|
| `NODE_FUNCTION_ALLOW_BUILTIN=crypto` | Permite firmar en los nodos Code. |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` | Permite leer estas variables con `$env`. |
| `REMINDERS_SIGNING_SECRET` | Secreto compartido con el origen. **Nunca** lo pegues en el flujo ni en chats. |
| `REMINDERS_QUIET_START_HOUR` / `REMINDERS_QUIET_END_HOUR` | Horario silencioso, en la zona del negocio (21 y 9 por defecto). Lo que cae dentro espera a la hora de fin. |
| `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION` | Número de WhatsApp Cloud API (`v21.0` por defecto). |
| `REMINDERS_DUE_URL`, `REMINDERS_CRON` | Solo para el flujo 02 (cron `17 10 * * *` por defecto). |
| `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `CONSENT_REVOKE_URL`, `OPT_OUT_KEYWORDS`, `OPT_OUT_CONFIRMATION` | Solo para el flujo 03. |

**Credenciales:** al importar, asigna en cada nodo HTTP una credencial *Header Auth*:
- `Authorization: Bearer <token>` de WhatsApp;
- la del origen, para el flujo 02.

Los archivos traen el marcador `REEMPLAZAR`.

## Probado

Probado el 3 de diciembre de 2026 en n8n 3.4.2 (Docker local), importando los tres flujos y activando el 01:
- Firma incorrecta → **401**.
- Contacto sin consentimiento → **202**, acuse `skipped` con firma válida.
- Contacto con consentimiento → **202**. Intentó enviar a WhatsApp, que falló por falta de red en la prueba, y mandó un acuse `failed` con firma válida.

**Sin probar:**
- el envío real a Meta;
- el flujo 02;
- el flujo 03;
- el descarte de una clave repetida.

Pruébalos con un número de prueba de Meta antes de usarlos con clientes.

## Conectarlo a ReymenApp (Workshop)

ReymenApp usa el **flujo 02 (barrido)** porque la plataforma no tiene cron. El secreto es el `n8nWebhookSecret` de la organización: **no** es uno compartido entre organizaciones.

| Variable / credencial en n8n | Valor |
|---|---|
| `REMINDERS_DUE_URL` | `https://<app>/api/v1/workshop/maintenance-reminders/due?orgId=<ORG_ID>&template=<plantilla_meta>&language=es_MX` |
| Credencial «Sistema origen» (Header Auth) | Nombre `X-Api-Key`, valor = `n8nWebhookSecret` de la organización |
| `REMINDERS_SIGNING_SECRET` | El mismo `n8nWebhookSecret`. Firma los acuses que llegan a `callbackUrl`. |
| `CONSENT_REVOKE_URL` (flujo 03) | `https://<app>/api/webhooks/n8n/workshop-consent-revoke?orgId=<ORG_ID>` |

**Qué devuelve el endpoint de pendientes:**
- solo clientes con permiso vigente (`WorkshopReminderConsent`) y teléfono;
- vencimientos de los últimos 30 días (revisión a 6 meses de la última entrega, fecha o kilometraje de próximo servicio);
- nada de lo que ya se envió u omitió;
- un fallo se vuelve a ofrecer con la clave `…:r1`, hasta 3 intentos.

Los `params` de la plantilla son, en orden: `[nombre, vehículo, tipo de recordatorio]`.
