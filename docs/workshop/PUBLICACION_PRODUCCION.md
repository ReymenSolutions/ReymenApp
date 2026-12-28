# Publicar Taller Wolf en producción

Lista de pasos. **Nada de esto está hecho**: la publicación está detenida hasta que Lance la autorice por escrito. El código está en la rama de TEST `codex/workshop-wolf-site-crm`; producción corre `main`.

## Antes

- [ ] Lance autoriza publicar.
- [ ] Ricardo confirma teléfono público (871 107 9931), festivos cerrados y precios del catálogo.
- [ ] La rama de TEST se integra a `main` con todas las comprobaciones en verde. Incluye también lo que ya está en esa rama de Reventa y Lealtad: revisarlo antes.
- [ ] Respaldo de la base de producción (lo hace también `activate-wolf-booking-production.sh`).

## Aplicación

- [ ] Compilar `main` y aplicar migraciones con `prisma migrate deploy`. La última es `20270106090000_workshop_business_details` y solo agrega columnas.
- [ ] En Reymen, organización `taller-wolf`: CRM y Talleres activos, zona horaria `America/Monterrey`, horario L–V 9:00–19:00 y S 9:00–15:00 (Citas → Configurar), teléfono y días cerrados (Talleres → Configuración).

## Sitio

El sitio publicado es la carpeta `sites/taller-wolf/v8`, sin compilación aparte.

- [ ] `sudo bash deploy/configure-wolf-production.sh`: levanta el sitio y define `WORKSHOP_WOLF_LANDING_ENABLED`, `WORKSHOP_WOLF_ORG_ID` y `WORKSHOP_WOLF_SITE_ORIGIN=https://tallerwolf.com`.
- [ ] `sudo bash deploy/activate-wolf-booking-production.sh`: define `WORKSHOP_WOLF_BOOKING_ENABLED` y `WORKSHOP_WOLF_ARRIVAL_SERVICE_ID`, y conecta el botón «Agendar Cita» de la SmartCard.
- [ ] Citas desde el chat: agregar `WORKSHOP_WOLF_CHAT_BOOKING_ENABLED: "true"` al servicio `app` de `docker/docker-compose.wolf-production.yml`. Volver a configurar el sitio la conserva. Sin ella el chat manda al formulario.
- [ ] Avisos por WhatsApp (`WORKSHOP_WOLF_WHATSAPP_*`): dejarlos apagados hasta conectar el número.

| Ruta en tallerwolf.com | Para qué | Método |
|---|---|---|
| `/api/workshop/public/inquiries` | Cotizar | POST |
| `/api/workshop/public/arrival-slots` | Horarios libres | GET |
| `/api/workshop/public/business` | Dirección y horario que muestran las páginas | GET |
| `/api/workshop/public/appointments` | Agendar | POST |
| `/api/workshop/public/appointment-requests` | Cita desde el chat | POST |
| `/api/public/chat` | Chat | POST |
| `/api/public/leads` | WhatsApp que deja el visitante | POST |

Todas pasan por `docker/nginx.wolf-production.conf` hacia el contenedor de producción.

## Buscadores

- `robots.txt`: el de la carpeta es el de prueba (`Disallow: /`). `nginx.wolf-production.conf` responde otro que permite el rastreo y anuncia el mapa.
- `sitemap.xml` y la dirección canónica de cada página los genera `herramientas/paginas-v8.js`.

## Comprobar después

- [ ] `https://tallerwolf.com/robots.txt` dice `Allow: /`; `/sitemap.xml` abre.
- [ ] `/api/workshop/public/arrival-slots?date=<día hábil>` devuelve horarios.
- [ ] Una cotización, una cita y un chat marcados PRUEBA llegan una sola vez cada uno. Cancelarlos después.

## SmartCard pública

Vive en su propia base, no en este repositorio. En su editor: quitar «Facturación CFDI» mientras Reymen no facture y cambiar el logo si no se distingue sobre el fondo.

## Volver atrás

Restaurar el archivo `docker-compose.wolf-production.yml` guardado en `backups/` y levantar de nuevo `app` y `wolf-public`. Las columnas nuevas no estorban a la versión anterior.
