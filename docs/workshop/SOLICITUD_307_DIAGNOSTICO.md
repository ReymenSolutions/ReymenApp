# Diagnóstico: POST 307 en la solicitud web de Taller Wolf (TEST)

Fecha: 18 de diciembre de 2026. Rama: claude/wolf-solicitud-307, a partir de 648d42a.

## Resumen

El 307 no sale del código de la solicitud en la app de TEST. La explicación con más evidencia es que lo devolvía la app de producción cuando el Nginx del sitio de prueba le mandaba la petición por error. El repositorio ya corrige ese destino, pero la corrección solo se aplica en el VPS cuando se vuelve a crear el contenedor del sitio. Por eso no se cambió código en esta rama: falta comprobar el servidor.

**Comprobado (en el repositorio y en el historial):**

- El incidente del 3 de diciembre está documentado en docs/workshop/PROGRESS.md («TEST: el formulario de la web llegaba también a producción»): de doce envíos de prueba, seis respondieron 307 a https://app.reymen.mx/login.
- El commit d47995e (3 dic) cambió el destino de inquiries de `http://app:3000` a `http://reymen-test-app:3000`. Los otros dos destinos (arrival-slots y appointments) llegaron después en cb5ef00 (4 dic), ya con `reymen-test-app`. Hoy los tres apuntan a `reymen-test-app:3000` en docker/nginx.wolf-site.conf.
- deploy/test/update.sh no recrea el contenedor del sitio. Sí lo recrean deploy/test/refresh-wolf-site.sh y los dos scripts que lo invocan al final: deploy/test/configure-wolf-site.sh y deploy/test/configure-wolf-booking.sh.

**No comprobado:**

- Si el contenedor que corre hoy en el VPS todavía tiene `app:3000`. Depende de si se ejecutó alguno de esos tres scripts después del 3 de diciembre. El comando de abajo lo resuelve.
- Si hoy el alias `app` de `proxy-net` sigue resolviendo también a la app de producción.
- Qué petición fue el 200 del registro del 26 de noviembre.
- Qué hizo exactamente el navegador después del 307 (seguir la redirección hacia otro dominio, CORS o CSP).

## Lo que se revisó

| Pieza | Archivo | Qué hace | ¿Puede dar 307? |
|---|---|---|---|
| Formulario v8 | sites/taller-wolf/v8/assets/app.js | `fetch("/api/workshop/public/inquiries", { method: "POST", credentials: "same-origin" })`, ruta relativa, sin barra final | No. Mismo origen, sin barra final |
| Ruta pública | src/app/api/workshop/public/inquiries/route.ts | Revisa origen, organización, límites y guarda Lead + solicitud. Solo responde JSON: 200, 400, 403, 404, 422, 429 o 500 | No. No tiene ninguna redirección |
| Proxy de Next | src/proxy.ts | `/api/workshop/public/` está en las rutas públicas (`isPublicWorkshopRoute`), pasa sin sesión | En esta versión no. Una versión **sin** esa línea responde 307 a /login a todo lo que no tenga sesión (`NextResponse.redirect` usa 307 por omisión) |
| Barra final | next.config.ts | Sin `trailingSlash`. Next solo redirige `/ruta/` → `/ruta` con 308, y el formulario no usa barra final | No (sería 308) |
| http → https | nginx-proxy del VPS | Redirige con 301 | No (sería 301) |
| CORS | — | El formulario y la API se sirven desde el mismo dominio (test.tallerwolf.com); no hay petición entre orígenes | No |
| Nginx del sitio de prueba | docker/nginx.wolf-site.conf | Pasa solo los endpoints públicos a la app | **Sí, con la versión anterior** (ver abajo) |

## Causa (historial)

La prueba en vivo del 3 de diciembre mandó doce envíos vacíos: seis respondieron desde TEST con 400 y seis con **307 a https://app.reymen.mx/login**, es decir, desde producción (docs/workshop/PROGRESS.md).

La plantilla de entonces decía `proxy_pass http://app:3000`. Los servicios de TEST (docker/docker-compose.test.yml) y de producción (docker/docker-compose.prod.yml) se llaman `app`, y el de TEST está en la red compartida `proxy-net`. Según ese registro, Nginx alternaba entre ambas apps. La app de producción trataba el POST como una visita sin sesión y su src/proxy.ts respondía 307 a /login (`NextResponse.redirect` usa 307 por omisión).

La plantilla vigente usa el nombre único del contenedor, `reymen-test-app:3000`, en los tres endpoints. No queda ningún `http://app:3000` en docker/nginx.wolf-site.conf.

## Por qué el navegador mostraba un error genérico aunque hubo un 200 (hipótesis, no comprobada)

`fetch` sigue las redirecciones por omisión. Si el 307 llevaba a https://app.reymen.mx/login, el destino era otro dominio. Como el formulario manda `Content-Type: application/json`, el navegador tendría que pedir permiso CORS a ese dominio antes de repetir el POST; sin ese permiso, `fetch` falla con error de red y el código cae en el `catch`. La versión del 26 de noviembre mostraba entonces el error genérico. El 200 sería otra petición que sí llegó a TEST y creó el Lead. Esta secuencia coincide con los registros, pero no se puede demostrar con ellos qué petición fue cada una ni si el navegador llegó a repetir el POST.

La versión actual del formulario ya maneja este caso: si la primera petición falla sin respuesta clara, repite **una** vez con el mismo `requestKey`; la ruta reconoce la clave repetida y no crea un segundo Lead. Si tampoco se confirma, muestra «No pudimos confirmar el envío. Es posible que ya haya llegado…» en lugar de un error genérico.

## Por qué puede seguir pasando aunque el código esté corregido

La plantilla se monta como `/etc/nginx/templates/default.conf.template` y la imagen nginx:alpine la convierte en configuración **solo al arrancar el contenedor** (docker/docker-compose.test.yml, servicio `wolf-site`). deploy/test/update.sh no recrea ese contenedor. Lo recrean refresh-wolf-site.sh, configure-wolf-site.sh y configure-wolf-booking.sh. Si después del 3 de diciembre no se corrió ninguno, reymen-test-wolf-site seguiría con `app:3000` aunque el repositorio del VPS ya tenga la plantilla nueva.

## Comando de diagnóstico (solo lectura)

En el VPS de TEST, una sola línea. Solo lee el archivo de Nginx que el contenedor generó al arrancar; no muestra secretos ni cambia nada:

```
sudo docker exec reymen-test-wolf-site grep -h proxy_pass /etc/nginx/conf.d/default.conf
```

- **Bien:** las tres líneas dicen `proxy_pass http://reymen-test-app:3000;`.
- **Mal:** alguna dice `http://app:3000`. Hay que recrear el sitio con deploy/test/refresh-wolf-site.sh. Eso ya no es solo lectura y lo decide Reynol.

No se proponen pruebas con POST desde fuera: gastan el límite de Nginx del sitio y, si la configuración vieja sigue activa, parte de ellas llegaría a producción.

## Lo que no se cambió y por qué

- No se cambió código: la causa está en la configuración activa del servidor y la plantilla del repositorio ya está corregida.
- No se tocó el servidor ni producción.

## Preguntas para Reynol

1. ¿Se ejecutó deploy/test/refresh-wolf-site.sh en el VPS después del 3 de diciembre? El comando de diagnóstico lo confirma.
2. Endurecimiento opcional del formulario: agregar `redirect: "error"` al `fetch` de sites/taller-wolf/v8/assets/app.js. Así cualquier redirección se trataría como envío no confirmado, sin depender de cómo resuelva el navegador una redirección hacia otro dominio (no está comprobado si reenvía los datos). No se hizo porque no es la causa del 307 y cambia el comportamiento del sitio; si se aprueba, va con prueba automática.
3. docker/nginx.staging.conf también usa `proxy_pass http://app:3000`. En docker/docker-compose.staging.yml sus servicios usan las redes `staging` e `ingress`, no `proxy-net`, así que en principio no comparte el nombre con producción. No se revisó en el VPS.
4. ¿Conviene que deploy/test/update.sh llame a refresh-wolf-site.sh al terminar, para que el sitio no se quede con una configuración vieja?
5. src/proxy.test.ts (7 pruebas) no tiene un caso para `/api/workshop/public/…`. Una prueba que compruebe que esas rutas no se redirigen a /login evitaría que un cambio futuro en src/proxy.ts vuelva a producir el 307 desde la propia app de TEST. No se agregó porque esta tarea pedía no tocar código cuando la causa es del servidor.

## Verificación local

- npx vitest run src/proxy.test.ts src/lib/workshop/visitor-bucket.test.ts src/lib/client-ip.test.ts: 3 archivos, 14 pruebas, todas pasan.
- npx tsc y npx eslint: no aplican, esta rama solo agrega documentación.
- Prueba real contra test.tallerwolf.com: NO PROBADO (local). Depende del comando de diagnóstico.
