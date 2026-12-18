# Diagnóstico: POST 307 en la solicitud web de Taller Wolf (TEST)

Fecha: 18 de diciembre de 2026. Rama: claude/wolf-solicitud-307, a partir de 648d42a.

## Resumen

El 307 **no lo produce el código de la solicitud en la app de TEST**. Lo produce la app de **producción** cuando el Nginx del sitio de prueba le manda por error la petición. La causa ya se corrigió en el repositorio el 3 de diciembre (commit d47995e), pero esa corrección **solo se activa en el VPS cuando se vuelve a crear el contenedor del sitio**. Por eso no se cambió código en esta rama: lo que falta es comprobar el servidor.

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

## Causa

La prueba en vivo del 3 de diciembre (docs/workshop/PROGRESS.md, sección «TEST: el formulario de la web llegaba también a producción») mandó doce envíos vacíos: seis respondieron desde TEST con 400 y seis respondieron **307 a https://app.reymen.mx/login**, es decir, desde producción.

La plantilla anterior de Nginx decía `proxy_pass http://app:3000`. En la red Docker compartida `proxy-net`, el nombre `app` lo tienen **dos** contenedores: la app de TEST y la de producción (los dos servicios se llaman `app` en sus archivos de Compose). Docker contesta ese nombre con ambas IP y Nginx alternaba entre ellas. La app de producción, que entonces no tenía la ruta pública de Workshop, trataba el POST como una visita sin sesión y respondía 307 a /login.

La corrección vigente en docker/nginx.wolf-site.conf usa el nombre único del contenedor: `proxy_pass http://reymen-test-app:3000` en los tres endpoints (inquiries, arrival-slots y appointments). No queda ningún `http://app:3000` en esa plantilla.

## Por qué el navegador mostraba un error genérico aunque al final hubo 200

`fetch` sigue las redirecciones por omisión. Al recibir el 307, el navegador repite el POST en https://app.reymen.mx/login, que es **otro dominio**. Esa respuesta no trae permisos CORS para test.tallerwolf.com, así que `fetch` falla con un error de red y el código cae en el `catch`. La versión del 26 de noviembre mostraba entonces el error genérico. El 200 del registro corresponde a otra petición que sí llegó a TEST (un nuevo intento) y fue la que creó el Lead. Esta secuencia coincide con los registros, pero no se puede demostrar a partir de ellos qué petición fue cada una.

La versión actual del formulario ya maneja este caso: si la primera petición falla sin respuesta clara, repite **una** vez con el mismo `requestKey`; la ruta reconoce la clave repetida y no crea un segundo Lead. Si tampoco se confirma, muestra «No pudimos confirmar el envío. Es posible que ya haya llegado…» en lugar de un error genérico.

## Por qué puede seguir pasando aunque el código esté corregido

La plantilla se monta como `/etc/nginx/templates/default.conf.template` y la imagen nginx:alpine la convierte en configuración **solo al arrancar el contenedor** (docker/docker-compose.test.yml, servicio `wolf-site`). deploy/test/update.sh no vuelve a crear ese contenedor. Si después del 3 de diciembre no se ejecutó deploy/test/refresh-wolf-site.sh, el contenedor reymen-test-wolf-site sigue usando la configuración vieja con `app:3000`, aunque el repositorio del VPS ya tenga la nueva.

## Comando de diagnóstico (solo lectura)

**Opción A, en el VPS de TEST (la más segura para concluir).** Solo lee la configuración activa del contenedor:

```
sudo docker exec reymen-test-wolf-site grep -h proxy_pass /etc/nginx/conf.d/default.conf
```

- **Bien:** las tres líneas dicen `proxy_pass http://reymen-test-app:3000;`.
- **Mal:** alguna dice `http://app:3000`. Hace falta recrear el sitio con deploy/test/refresh-wolf-site.sh (eso ya no es solo lectura: decidirlo Reynol).

**Opción B, desde la computadora de Lance, sin entrar al servidor.** Manda seis POST vacíos y **sin** cabecera Origin. La app de TEST los rechaza en la primera línea de la ruta (403, «origin») antes de consultar la base, así que no guarda nada ni gasta el cupo de solicitudes.

En Windows (PowerShell), una sola línea:

```
1..6 | % { curl.exe -s -o NUL -w "%{http_code} %{redirect_url}\n" -X POST https://test.tallerwolf.com/api/workshop/public/inquiries }
```

En Mac o Linux, una sola línea:

```
for i in 1 2 3 4 5 6; do curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" -X POST https://test.tallerwolf.com/api/workshop/public/inquiries; done
```

- **Bien:** las seis líneas dicen `403` y nada más.
- **Mal:** alguna línea dice `307 https://app.reymen.mx/login`. Sigue la configuración vieja.
- Si salen `401`, el sitio tiene contraseña en el proxy de entrada y esta opción no sirve; usar la opción A.

Límite de la opción B: si producción ya tiene la ruta pública de Workshop (por ejemplo, tras publicar Citas), también respondería 403 y no se notaría la diferencia. Por eso la opción A es la que confirma.

## Lo que no se cambió y por qué

- No se cambió código: la causa está en la configuración activa del servidor y la plantilla del repositorio ya está corregida.
- No se tocó el servidor ni producción.

## Preguntas para Reynol

1. ¿Se ejecutó deploy/test/refresh-wolf-site.sh en el VPS después del 3 de diciembre? Si no, la opción A lo confirmará.
2. Endurecimiento opcional del formulario: agregar `redirect: "error"` al `fetch` de sites/taller-wolf/v8/assets/app.js. Hoy, ante cualquier redirección, el navegador vuelve a mandar nombre, teléfono y vehículo al destino de la redirección (otro dominio). Con ese cambio no se reenvían y se mostraría «No pudimos confirmar el envío». No se hizo porque no es la causa del 307 y cambia el comportamiento del sitio; si se aprueba, va con prueba automática.
3. docker/nginx.staging.conf también usa `proxy_pass http://app:3000`. En docker/docker-compose.staging.yml sus servicios usan las redes `staging` e `ingress`, no `proxy-net`, así que en principio no comparte el nombre con producción. No se revisó en el VPS.
4. ¿Conviene que deploy/test/update.sh llame a refresh-wolf-site.sh al terminar, para que el sitio no se quede con una configuración vieja?
5. src/proxy.test.ts (7 pruebas) no tiene un caso para `/api/workshop/public/…`. Una prueba que compruebe que esas rutas no se redirigen a /login evitaría que un cambio futuro en src/proxy.ts vuelva a producir el 307 desde la propia app de TEST. No se agregó porque esta tarea pedía no tocar código cuando la causa es del servidor.

## Verificación local

- npx vitest run src/proxy.test.ts src/lib/workshop/visitor-bucket.test.ts src/lib/client-ip.test.ts: 3 archivos, 14 pruebas, todas pasan.
- npx tsc y npx eslint: no aplican, esta rama solo agrega documentación.
- Prueba real contra test.tallerwolf.com: NO PROBADO (local). Depende de los comandos de arriba.
