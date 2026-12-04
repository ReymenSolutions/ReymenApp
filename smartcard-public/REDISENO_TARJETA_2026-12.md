# Rediseño premium de la tarjeta pública — 4 de diciembre de 2026

Archivo: `apps/public/components/ProfileView.tsx`, más `IconCheck` e `IconReymen` en `icons.tsx`. Solo cambia lo visual: mismas secciones y orden, mismos datos y mismas rutas de clic (`/c/{slug}/{kind}`, `/l/{id}`, `/api/vcard/{slug}`, `/feedback`).

**Qué cambia**
- **Fondo plano** y un solo color de acento por variante. El resto es neutro: texto negro o blanco y gris secundario. Se quitó la franja de color de arriba.
- **Encabezado:** marca «REYMEN» discreta en el acento. El logo del negocio, si existe, pasa a la derecha.
- **Avatar:** color sólido del acento con iniciales serif, anillo fino y verificación abajo a la derecha. «Empresa» lleva una verificación pequeña.
- **Puesto y «ENLACES»:** mayúsculas con espaciado amplio.
- **Botones de contacto:** borde fino e ícono en el acento.
- **«Guardar contacto»:** texto blanco o casi negro, el que contraste más con el acento. Debajo: «Se guarda en tu teléfono en 1 toque».
- **Enlaces:** filas con ícono en círculo fino, título y subtítulo (el campo `subtitle` del enlace, si existe). Los enlaces de reseñas sin subtítulo muestran 5 estrellas decorativas, que no representan una calificación real.
- **Redes:** pequeñas y en gris.
- **Ubicación:** «Abre en Maps». No se muestra distancia ni tiempo porque requeriría la ubicación del visitante.
- **Pie:** «Creado con Reymen · Reportar problema». Muestra la versión solo si existe `NEXT_PUBLIC_APP_VERSION`.

**Variantes por `layout`, si no hay `background_color` propio**

| Variante | Fondo | Acento |
|---|---|---|
| minimal | #F5F2ED | #6C5CE7 |
| dark | #1A1A1A | #22D3EE |
| corporate | #DBEAFE | #2563EB |
| real_estate | #F5E6D3 | #B45309 |

Si el acento de un tema claro de color no es el de fábrica, el fondo se tiñe del acento.

**Accesibilidad:** el gris secundario en los temas claros es `#5B6270`, porque `#6B7280` queda en 3.9–4.4:1 sobre esos fondos. El acento como texto se ajusta si no llega a 4.5:1. axe-core: 0 problemas de contraste en las 4 variantes.

**Migración** `supabase/migrations/20261204120001_premium_theme_accents.sql`: actualiza los acentos de minimal y real_estate solo si conservan el color de fábrica. Se aplica a mano en Supabase, porque `deploy/update.sh` no corre migraciones. Sin ella, esas dos variantes conservan su acento anterior (#4F46E5 y #D4A373).

**Admin:** el aviso de bajo contraste en Ajustes → Temas usa la regla nueva (texto blanco o #111111 sobre el acento).

## Réplica en ReymenApp y vista en TEST

- `src/components/portal/SmartcardCardPreview.tsx`, la réplica que se ve al editar un perfil en `/portal/smartcard`, usa el mismo diseño. La paleta compartida está en `cardPalette()` de `src/lib/smartcard-theme.ts`, y `resolveCardTokens` ahora incluye `layout`.
- `/portal/smartcard/diseno` es una galería con las 4 variantes y un perfil ficticio, **solo en el ambiente de prueba** (`REYMEN_ENV=test`). En producción responde 404. Hace falta porque TEST no tiene llaves de SmartCard y el portal ahí muestra «no configurado»; desde ese aviso hay un enlace a la galería.

## Plantilla personalizada: Taller Wolf (4 dic 2026)

Solo para los perfiles con el theme `taller_wolf` (`layout: 'wolf'`); las demás plantillas no cambian.

- **Tarjeta pública:** `apps/public/components/WolfProfileView.tsx`. `ProfileView` la usa cuando `layout === 'wolf'`. Replica el diseño aprobado del 4 dic 2026, con medidas tomadas del mockup a 390 px de ancho:
  - fondo oscuro con textura tenue;
  - avatar de 96 px con aro rojo y un globo que abre la web;
  - botones Llamar, WhatsApp (logo verde) y Correo con contorno de 1 px `#E11D2E` y fondo gris oscuro neutro `#1C1C21` (antes `#1F2937`, se veía azul);
  - «Guardar contacto» con contorno;
  - el primer enlace como botón rojo grande (`#B5212F`) con su subtítulo debajo;
  - los demás enlaces como filas con ícono rojo (estrella de contorno para Reseñas) y subtítulo;
  - «Cómo llegar» con pin rojo relleno;
  - pie «Garantía 90 días / 5,000 km • Factura bajo demanda» y «Creado con Reymen • v2.1.0 • Reportar problema».
- **Avatar:** siempre es el lobo del logo oficial (`apps/public/public/taller-wolf-lobo.webp`, recortado del logo con fondo transparente), no la foto del perfil.
- **Versión del pie:** `v2.1.0` es la versión de esta plantilla (`WOLF_TEMPLATE_VERSION`), no la de la app, que sigue en 0.1.0.
- **Datos del perfil:**

  | En la tarjeta | Campo |
  |---|---|
  | Nombre | `display_name` |
  | Línea de servicios | `job_title` |
  | Dirección | `address` |
  | Horario | `bio` |
  | «Toca el lobo • Visita nuestra web» | `website`, si existe |
  | Subtítulo de cada enlace | `subtitle` |

- **Íconos nuevos para enlaces:** `calendar` y `document`, en `packages/lib/src/link-icons.ts` y en `src/lib/smartcard-link-icons.ts` de ReymenApp.
- **Migración** `supabase/migrations/20261204120002_taller_wolf_template.sql`: amplía el constraint de íconos y crea el theme `taller_wolf`. Se aplica a mano en Supabase.
- **En ReymenApp:**
  - el editor de enlaces del portal tiene un subtítulo opcional (`saveProfileLink` guarda `subtitle`, máximo 120 caracteres);
  - la réplica `SmartcardCardPreview` delega en `SmartcardWolfReplica`, con el mismo diseño y el mismo lobo (`public/taller-wolf-lobo.webp`);
  - la galería de TEST `/portal/smartcard/diseno` la muestra aparte, con los datos públicos del taller.

**Quién la puede usar:** el tema «Taller Wolf» lo asigna el equipo de Reymen desde el admin de ReymenApp: Admin → SmartCard → Perfiles → «Tema visual». `admin.reymen.mx` ya no se usa. En el portal de ReymenApp (`getProfileThemeInfo`) las plantillas personalizadas (`CUSTOM_TEMPLATE_LAYOUTS`, hoy `wolf`) no se ofrecen a otras empresas; solo aparecen en el perfil que ya las tiene.

**Estado en producción (4 dic 2026):**
- App en `2c62c9f`, que incluye #205 y #206.
- SmartCard desplegado con `smartcard-public/deploy/update.sh`.
- Las dos migraciones de Supabase aplicadas: existe el theme `taller_wolf`.
- Perfil de Taller Wolf transferido desde TEST; hay un registro `organization.wolf_profile_promoted` en `AuditLog`.
- `admin.reymen.mx` (`admin`) y `ops.reymen.mx` (`ops`) se apagan. ReymenApp los reemplaza: Admin → SmartCard tiene todas las pantallas del admin, menos la subida de foto o logo a Storage (allá se pega la URL), y el portal de cada cliente → SmartCard reemplaza a ops (el SSO hacia ops ya no se usa). `deploy/update.sh` ahora reconstruye solo `public`. Mientras ese cambio no esté en `main`, correr `update.sh public`. Para apagarlos de forma reversible: `docker compose -f infra/docker-compose.yml stop admin ops` en `/home/emilianorm/reymen-smartcard`; con `up -d admin ops` vuelven.

**Configurar el perfil de Taller Wolf:**
1. En `app.reymen.mx` → Admin → Clientes → Taller Automotriz Wolf → pestaña SmartCard → «Crear su empresa en SmartCard». Crea y vincula la empresa, activa SmartCard con el límite del plan y da acceso a los usuarios activos.
2. En el portal del taller → SmartCard → Equipo → «Crear su tarjeta». Luego, en Tarjetas → «Editar perfil»:
   - **Perfil:**
     - Nombre a mostrar: «Taller Wolf»;
     - Puesto: «Afinación, frenos, suspensión y diagnóstico»;
     - Bio: «Lun–Vie 9:00–19:00 · Sáb 9:00–15:00».
     - La foto no se usa: el avatar siempre es el lobo del logo.
   - **Contacto y redes:**
     - Teléfono y WhatsApp: los del taller;
     - Correo: `ricardo@tallerwolf.com`;
     - Sitio web: la dirección final de la web. Activa el lobo, el globo y «Toca el lobo».
     - Dirección: la del taller;
     - URL de Google Maps: opcional; si se deja vacía, se busca la dirección.
   - **Links:** se muestran en el orden en que se agregan; el primero es el botón rojo grande.

     | Orden | Título | Ícono | Subtítulo | URL sugerida |
     |---|---|---|---|---|
     | 1 | Cotizar servicio | Cotización / documento | Obtén una cotización rápida y sin compromiso. | página `cotizar.html` de la web |
     | 2 | Agenda tu cita | Agenda / cita (calendario) | Programa fecha y hora con el taller | `https://wa.me/<whatsapp>?text=Hola%2C%20quiero%20agendar%20una%20cita` |
     | 3 | Factura bajo demanda | Reseñas (estrella) | Solicita tu CFDI tras el servicio | `https://wa.me/<whatsapp>?text=Hola%2C%20quiero%20solicitar%20mi%20factura` |

     El portal no reordena links; el orden se cambia en Admin → SmartCard → Perfiles.
3. En `app.reymen.mx` → Admin → SmartCard → Perfiles → perfil del taller: «Tema visual: Taller Wolf» y, si se quiere, slug `taller-wolf`. Guardar con «Guardar perfil».
4. Abrir «Ver tarjeta real» (`https://link.reymen.mx/<slug>`) y probar Llamar, WhatsApp, Correo, el lobo, cada link y «Cómo llegar».
