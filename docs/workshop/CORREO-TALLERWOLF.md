# Correo con el dominio tallerwolf.com (GoDaddy)

Guía para crear direcciones como `ricardo@tallerwolf.com`. Estado comprobado el 3 de diciembre de 2026 con DNS público:

| Registro | Valor actual | Qué significa |
|---|---|---|
| NS | `ns69/ns70.domaincontrol.com` | El DNS lo administra **GoDaddy**: ahí se agregan los registros. |
| A `@` | `158.69.213.163` | Apunta al VPS de la web. **No borrarlo.** |
| MX | *(ninguno)* | Todavía **no hay correo**: un mensaje a `@tallerwolf.com` hoy rebota. |
| TXT SPF | *(ninguno)* | Falta autorizar qué servidor envía correo del dominio. |
| `_dmarc` | `v=DMARC1; p=quarantine; …onsecureserver.net` | GoDaddy lo puso por defecto. Sin SPF/DKIM, cualquier envío se iría a spam. |

> Comprar el dominio **no incluye buzones**. GoDaddy a veces ofrece una prueba gratis, pero el buzón es un producto aparte que se paga por usuario. Revisa el precio vigente en tu cuenta antes de contratar.

## Opción recomendada: correo de GoDaddy (Microsoft 365)

Es la más sencilla porque el DNS ya está en GoDaddy: al conectar el buzón, GoDaddy crea solo los registros MX, SPF y autodiscover.

1. Entra a <https://account.godaddy.com/products> con la cuenta donde está `tallerwolf.com`.
2. Busca **Correo electrónico y Microsoft 365** (o **Email & Office**). Si ya aparece una prueba gratis, pulsa **Configurar**. Si no, elige un plan (para un solo buzón basta el más básico, «Email Essentials» o equivalente).
3. Elige el dominio **tallerwolf.com**.
4. Crea el usuario:
   - Dirección: `ricardo` → queda `ricardo@tallerwolf.com`.
   - Nombre: el de la persona.
   - Contraseña: fuerte y guardada en un gestor de contraseñas. **No la mandes por WhatsApp ni chat.**
5. Cuando pregunte por el DNS, acepta **Configuración automática / Agregar registros**.
6. Espera de 15 minutos a 1 hora y entra a <https://outlook.office.com> con `ricardo@tallerwolf.com`.
7. Activa la **verificación en dos pasos** de ese buzón.
8. Para usarlo en el celular: app **Outlook** → Agregar cuenta → la dirección completa.

### Direcciones sugeridas

- `ricardo@tallerwolf.com`: buzón principal (usuario de pago).
- `contacto@tallerwolf.com` y `privacidad@tallerwolf.com`: créalos como **alias** del mismo buzón (Microsoft 365 → Usuarios → *ricardo* → Administrar alias). Los alias no cuestan. `privacidad@` es el que necesita el aviso de privacidad (pendiente 4).

## Alternativas

- **Google Workspace** (Gmail con el dominio): se contrata en Google. Hay que copiar a mano en GoDaddy → DNS los registros MX y TXT que Google indique.
- **Zoho Mail**: tuvo un plan gratuito para pocos usuarios; confirma que siga disponible. También pide copiar sus registros MX/SPF/DKIM en GoDaddy.

Elige **solo uno**: dos proveedores con MX al mismo tiempo pierden correos.

## Comprobación (al final)

Desde cualquier terminal:

```bash
for t in MX TXT; do curl -s "https://dns.google.com/resolve?name=tallerwolf.com&type=$t" | python3 -m json.tool | grep '"data"'; done
```

Debe aparecer:
- al menos un **MX** del proveedor (con Microsoft 365: `…mail.protection.outlook.com`);
- **un solo** TXT que empiece con `v=spf1`. Nunca dos: dos SPF invalidan ambos.

Después:
1. Desde un Gmail personal, manda un correo a `ricardo@tallerwolf.com` y responde desde Outlook.
2. Si la respuesta cae en spam, activa **DKIM** en el panel del proveedor (Microsoft 365: Defender → Políticas → DKIM → `tallerwolf.com` → Habilitar). Te pedirá dos registros CNAME `selector1` y `selector2`; GoDaddy los agrega o se copian en DNS.
3. Con SPF y DKIM funcionando, el DMARC `p=quarantine` existente puede quedarse.

## Qué no tocar

- El registro **A `@` → 158.69.213.163** ni los de `test`/`www`: son de la web.
- No pegues contraseñas ni códigos de verificación en chats, correos o capturas.
- Este correo es para personas. Si más adelante ReymenApp debe **enviar** correos automáticos con este dominio, se configura aparte (otro SPF/DKIM del servicio de envío) y se documenta antes.
