# SmartCard en producción: qué corre y cómo se opera

Actualizado: 4 de diciembre de 2026.

## Qué corre

El código fuente está en `smartcard-public/` de este repo. Los datos viven en el proyecto de Supabase de SmartCard. En el VPS corre desde `/home/emilianorm/reymen-smartcard`, con `infra/docker-compose.yml`. El proxy enruta cada dominio por la variable `VIRTUAL_HOST` de su servicio.

| Servicio | Contenedor | Dominio | Estado |
|---|---|---|---|
| `public` | `reymen-public` | `link.reymen.mx` | **Encendido.** Muestra las tarjetas a los clientes finales |
| `admin` | `reymen-admin` | `admin.reymen.mx` | **Apagado** desde el 4 dic 2026 |
| `ops` | `reymen-ops` | `ops.reymen.mx` | **Apagado** desde el 4 dic 2026 |

Para confirmar el estado en el VPS: `sudo docker ps --format '{{.Names}}\t{{.Status}}' | grep reymen-`. Debe aparecer solo `reymen-public`.

## Dónde se administra ahora

Todo se hace en ReymenApp y en Supabase.

- **Equipo de Reymen:** `app.reymen.mx` → Admin → SmartCard. Pestañas:
  - Empresas, Titulares y Tarjetas;
  - Perfiles: tema visual, slug, y links con orden, ícono y activo o inactivo;
  - Analítica y Feedback;
  - Ajustes: temas, tipos de destino y slugs reservados.
- **Vincular un cliente:** Admin → Clientes → (cliente) → pestaña SmartCard. Ahí están «Crear su empresa en SmartCard», «Dar acceso» y «Aplicar límite del plan». La pestaña solo aparece si el cliente tiene el módulo NFC/QR.
- **Clientes:** su portal en `app.reymen.mx` → SmartCard. Tiene Resumen, Tarjetas, Equipo y «Editar perfil», con links, ícono y subtítulo.
- **Cambios de base sin pantalla:** las migraciones de `smartcard-public/supabase/migrations/` se aplican a mano en el editor SQL de Supabase. El despliegue no las corre.

## Por qué se apagaron admin y ops

- **`admin.reymen.mx`:** todas sus pantallas existen en Admin → SmartCard de ReymenApp. Lo único que no se trajo es la subida de foto o logo a Supabase Storage: en ReymenApp se pega la URL de la imagen. Las imágenes ya subidas siguen funcionando.
- **`ops.reymen.mx`:** el portal de cada cliente en ReymenApp lo reemplaza. ReymenApp ya no manda a nadie a ops; el puente SSO (`src/lib/smartcard-sso.ts`) sigue en el código, pero sin uso.
- **La tarjeta pública no depende de ninguno de los dos.**

## Comandos en el VPS

Cada comando va en una sola línea.

**Apagar admin y ops.** Es reversible y no borra nada. Por `restart: unless-stopped`, siguen apagados aunque se reinicie el servidor.
```bash
cd /home/emilianorm/reymen-smartcard && sudo docker compose -f infra/docker-compose.yml stop admin ops && sudo docker ps --format '{{.Names}}\t{{.Status}}' | grep reymen-
```

**Volver a encenderlos:**
```bash
cd /home/emilianorm/reymen-smartcard && sudo docker compose -f infra/docker-compose.yml up -d admin ops
```

**Desplegar la tarjeta pública.** `smartcard-public/deploy/update.sh` trae `main`, copia `smartcard-public/` a la carpeta viva y reconstruye los servicios indicados.
- Con el script nuevo, que por omisión reconstruye solo `public`. Ojo: el script decide qué reconstruir **antes** de bajar `main`, así que la primera corrida después de fusionar el cambio todavía usa el comportamiento anterior. Esa vez hay que agregar `public`; desde la siguiente ya no.
  ```bash
  sudo /home/emilianorm/reymen-ai-ops-preview/smartcard-public/deploy/update.sh
  ```
- Mientras `main` tenga el script anterior, que por omisión reconstruye `public admin ops`, hay que pedir solo `public`. Si se omite, admin y ops se vuelven a encender.
  ```bash
  sudo /home/emilianorm/reymen-ai-ops-preview/smartcard-public/deploy/update.sh public
  ```
- Para comprobarlo, esto debe dar `200`:
  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' https://link.reymen.mx/taller-wolf-lobo.webp
  ```

## Lo que ya no se usa

- **Admin → SmartCard → Administradores en ReymenApp:** esas cuentas solo servían para entrar a `admin.reymen.mx`, y sus invitaciones mandan a `admin.reymen.mx/auth/confirm`. No invitar desde ahí.
- **El SSO hacia ops:** `createSmartcardSsoToken`, `SMARTCARD_SSO_SECRET` y `SMARTCARD_OPS_URL` en `.env.example`.

## Para quitarlos del todo

Hacerlo después de unos días sin problemas.

1. Quitar los servicios `admin` y `ops` de `smartcard-public/infra/docker-compose.yml`. Quitar también `smartcard-public/apps/admin`, `smartcard-public/apps/ops` y su configuración de nginx en `smartcard-public/infra/nginx/`.
2. Borrar los registros DNS de `admin.reymen.mx` y `ops.reymen.mx`.
3. En Supabase → Authentication → URL Configuration, confirmar que «Site URL» y las «Redirect URLs» no apunten a `admin.reymen.mx` ni a `ops.reymen.mx`.
4. Quitar de ReymenApp la pestaña «Administradores» de Admin → SmartCard y el código del SSO.

Relacionado: `smartcard-public/REDISENO_TARJETA_2026-12.md` (rediseño de la tarjeta y plantilla de Taller Wolf) y `docs/DEPLOY.md` (respaldo de SmartCard).
