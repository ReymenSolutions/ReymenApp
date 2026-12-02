# Taller Wolf · Cambios de la landing

Archivo de registro para que Codex, Claude y cualquier agente que trabaje en este
sitio sepan qué se cambió, dónde y por qué. Leer antes de editar `index.html`.

## 2026-12-03 — El diseño del video v3 pasa al sitio v8 (el que sirve TEST)

- TEST sirve `v8/` desde la rama `codex/workshop-wolf-site-crm`, con el formulario conectado al CRM. La página suelta `index.html` de la v4 (abajo) se **eliminó** al unir `main` con esa rama. Su diseño y sus animaciones ahora viven en la portada de v8: `herramientas/home-video.js`, `v8/assets/styles.css` y `v8/assets/app.js`.
- Las imágenes `img/*.jpg` se movieron a `v8/assets/video/`.
- Por pedido de Reynol, la portada v8 es idéntica al video y **ya no tiene el auto 3D**.
- Diferencias con la v4, para integrarse con v8:
  - los servicios son 11 y abren `cotizar.html?service=…` (CRM) en lugar de WhatsApp;
  - «Cotiza tu servicio» lleva al formulario del CRM en vez de armar un WhatsApp;
  - el mapa usa el permiso de cookies de v8;
  - los textos tienen inglés;
  - se usan el encabezado, el pie, el chatbot y el aviso de cookies de v8.
- Detalle en `README.md` § «Portada idéntica al video v3».

## 2026-12-02 — Diseño v4: igual al video v3 (recorrido)

Pedido de Reynol: que la landing quede **igual que el video v3** (sin audio). Se le preguntó cómo manejar las imágenes
generadas con IA del video y eligió **«idéntico al video»**: se usan las imágenes del propio video, incluido el lobo
realista. Esto reemplaza la regla anterior de «no usar el lobo realista ni las fotos ilustrativas del video».

### Archivos
| Archivo | Cambio |
|---|---|
| `index.html` | Reescrito con el acomodo del video. Sigue siendo un solo archivo HTML+CSS+JS, sin dependencias ni backend |
| `img/hero.jpg` | **Nuevo.** Cuadro del video (2.5 s): motor + caliper rojo + lobo realista + «WOLF» y eslogan (texto dentro de la imagen; la página lleva un `h1` oculto con el texto para buscadores y lectores de pantalla) |
| `img/frenos.jpg` | **Nuevo.** Disco de freno con caliper «WOLF» del video (5.5 s), para «¿Qué necesita tu auto?» |
| `img/cierre-wolf.jpg` | **Nuevo.** Lobo realista + «WOLF» + eslogan del cierre rojo (9.0 s). Se borró el cursor del mouse que salía encima de la «W» |
| `taller-wolf-logo-limpio.png` | Sin cambios. Sigue en el encabezado, el chat de ejemplo, el ícono de la pestaña y Open Graph |

### Acomodo (igual al video, de arriba a abajo)
1. **Portada:** la imagen del video a todo lo ancho y el botón rojo con brillo «Cotizar por WhatsApp» abajo a la derecha. El encabezado fijo (logo, teléfono, «Pedir cotización») ya no se ve arriba, como en el video: aparece al bajar.
2. **«Un servicio para cada necesidad»:** 3×3 tarjetas negras con borde y brillo rojo abajo, ícono blanco de línea y nombre. Toda la tarjeta lleva a WhatsApp con el servicio. Son los mismos 9 servicios, sin precios.
3. **«¿Qué necesita tu auto?»:** «¿» rojo y pestañas a la izquierda (Frenos, Afinación, Diagnóstico, Suspensión, la activa en rojo) sobre la foto del disco, lado a lado también en celular. Debajo, el síntoma y el botón «Cotizar <servicio>».
4. **«¿Cotizar es así de fácil?»:** fondo rojo/negro. A la izquierda los 4 pasos con número en círculo, y el resaltado rojo en forma de flecha recorre los pasos cada 1.8 s. A la derecha, un celular con chat de WhatsApp en tema claro.
5. **«Confianza y Ubicación»:** escudo rojo y plata «Garantía 90 días · 5,000 km · en mano de obra» (SVG, texto real), mapa de Google con la dirección, horario (Lun-Vie 9am-7pm, Sáb 9am-3pm) y WhatsApp 8711079931. Debajo, los 4 compromisos (garantía, refacciones, autorización previa, entrega de lo reemplazado).
6. **Formulario de cotización:** no sale en el video, pero se conserva (mismos campos, validación y mensaje), con el estilo oscuro.
7. **Cierre rojo:** «¿Tu auto ya necesita servicio?» gigante en blanco itálica, botón rojo con borde blanco y la imagen del lobo con «WOLF».
8. **Pie** corto (dirección, teléfono, horario) y botón flotante de WhatsApp.
- En escritorio la página se ve como en el video: una columna de 560 px centrada sobre negro.

### Animaciones (también las del video)
Solo CSS y JavaScript sin librerías. Con «reducir movimiento» del sistema (`prefers-reduced-motion`) todas se apagan y
el contenido queda visible. Sin JavaScript también queda todo visible (clase `.js` en `<html>`).
| Animación | Dónde | Cómo |
|---|---|---|
| Entrada desde negro y desenfocada | Toda la página al abrir | `@keyframes pageIn` (1.2 s) |
| Zoom lento + destello de luz que cruza «WOLF» | Portada | `heroZoom` (9 s, ida y vuelta) + `shine` cada 4.5 s |
| Brillo que palpita | Botones rojos principales (`.btn.pulse`) | `glow` 2.4 s |
| Bloques que entran desenfocados al bajar | Títulos, tarjetas, mapa, etc. (`.reveal`) | `IntersectionObserver` + blur/opacidad/subida |
| Línea roja de las tarjetas que respira | Servicios | `line` 3 s, escalonada |
| Destello rojo + zoom al cambiar de pestaña | ¿Qué necesita tu auto? | clase `.switching` (0.6 s) |
| Flecha roja que se desliza de paso en paso | ¿Cotizar es así de fácil? | `scaleX` cada 1.8 s |
| Chat que se escribe solo, con «escribiendo…» | Celular | Empieza al verse y se repite cada ~4 s |
| Brillo del escudo | Garantía | `shieldGlow` 2.8 s |
| Barrido rojo diagonal, título con zoom, botón y lobo que suben, luces que corren | Cierre rojo | clase `.play` al llegar + `streaks` |

### Correcciones al video (errores del video, no se copian)
- Pasos: el video dice «Frenos cotización» y «Suspensión», y repite el número 3. Quedan los 4 pasos correctos: 1 Pides tu cotización, 2 Diagnóstico en taller, 3 Apruebas por escrito, 4 Entrega con garantía.
- Chat: en el video se repiten mensajes y dice «…te atendemos hoy mismo», una promesa no confirmada. Quedó: cliente «Hola, me gustaría cotizar una afinación mayor para mi auto» → taller «Claro, agenda tu cita» → cliente «Perfecto, ¿qué datos necesitan?» → taller «Marca, modelo, año y kilometraje, y te mandamos tu cotización». Los mensajes del cliente van a la derecha en verde.
- Se quitaron frases no confirmadas de la v3: «hoy mismo», «Diagnóstico rápido» y «Revisamos balatas…».
- La paleta de colores (BLACK/RED/WHITE/SILVER) que sale en la esquina del video no es parte de la página.

### Verificación (2026-12-02)
- Navegador en celular (390 px) y escritorio (1366 px): sin desbordes horizontales ni errores de JS.
- 15 enlaces a `wa.me/528711079931`. Las pestañas cambian el texto y el mensaje del botón. El formulario arma el mensaje con nombre, teléfono, marca, modelo, año, placas, kilometraje y falla.

## 2026-12-02 — Diseño v3 (basado en el video v3)

Aprobado por Reynol: que la landing quede igual que en la versión 3 del video
generado para la web (recorrido animado por la web). Es una EDICIÓN del archivo
existente `sites/taller-wolf/index.html`, no una landing nueva desde cero.

### Archivos tocados

| Archivo | Cambio |
|---|---|
| `sites/taller-wolf/index.html` | Rediseño v3 completo (ver abajo). Sigue siendo un solo archivo HTML+CSS+JS, sin dependencias ni backend. 548 → 720 líneas. |
| `sites/taller-wolf/README.md` | Estado actualizado a v3 + enlace a este archivo. |
| `sites/taller-wolf/CHANGES.md` | Este archivo (nuevo). |
| `sites/taller-wolf/taller-wolf-logo-limpio.png` | SIN CAMBIOS. Logo oficial, tal cual. |

### Qué cambió en `index.html`, por sección

1. **Paleta global (CSS `:root`)**: fondo claro `#f4f5f6` → negro `#0a0a0a`;
   superficies blancas → `#111214` / `#141518` / `#1a1c1f`; texto → `#f5f6f7`;
   rojo unificado a un solo rojo `#e30613` (antes `#d71920`) con oscuro `#b00510`.
   `theme-color` → `#0a0a0a`. Header fijo ahora oscuro y semitransparente.
2. **Hero**: logo más chico (220 px) + `WOLF` gigante en plata metálica
   (degradado gris-blanco, clase `.hero-wolf`, `h1` conserva "Taller Wolf" para
   lectores de pantalla con `.sr-only`); fondo con brillo rojo radial y zoom
   lento de 8 s (`heroZoom`); eslogan `MECÁNICA QUE TE RESPALDA` con líneas
   rojas (sin cambios de texto); botón rojo `Cotizar por WhatsApp` con pulso
   sutil (`btn-pulse`, cada 3 s); horario visible (sin cambios).
3. **Servicios**: título `Lo que hacemos por tu auto` → `Un servicio para cada
   necesidad` (con línea roja debajo del `h2`). Grid ahora 3 columnas también
   en móvil (tarjetas compactas, como en el video v3). Los 9 servicios son
   EXACTAMENTE los mismos, sin precios, con sus iconos SVG ya existentes:
   Afinación mayor, Afinación menor, Cambio de aceite y filtros, Frenos,
   Suspensión, Diagnóstico electrónico / escaneo, Revisión de 20 puntos,
   Cambio de batería, Rotación y balanceo. Borde rojo tenue y hover con borde
   rojo fuerte + elevación. Entrada escalonada al scroll (80 ms entre tarjetas).
4. **NUEVO — `¿Qué necesita tu auto?` (`#necesita`)**, entre Servicios y Por
   qué: 4 tabs (Frenos, Afinación, Diagnóstico, Suspensión), activa en rojo,
   con panel a la derecha (debajo en móvil) que cambia con fade de 300 ms y
   botón `Cotizar` propio por servicio. Usa solo los iconos SVG ya existentes
   en el archivo (`i-disc`, `i-wrench`, `i-scan`, `i-susp`) y paneles con
   degradado CSS. NO se agregaron fotos: no hay fotos reales del taller aún
   y no se presentan fotos de IA como si fueran del taller.
5. **Cómo funciona**: título `En 4 pasos` → `¿Cotizar es así de fácil?`.
   Los 4 pasos son los CORRECTOS que ya existían, sin cambios de texto:
   1. Pides tu cotización, 2. Diagnóstico en taller, 3. Apruebas por escrito,
   4. Entrega con garantía. Ahora en columna vertical a la izquierda con
   mockup de celular CSS a la derecha (debajo en móvil) que muestra el chat de
   WhatsApp: "Hola, me gustaría cotizar una afinación mayor para mi auto" →
   "Claro, agenda tu cita y lo atendemos hoy mismo." Los pasos se iluminan
   en rojo al entrar en vista.
6. **Formulario de cotización**: SIN CAMBIOS de funcionamiento. Mismos campos
   (Nombre, Teléfono/WhatsApp, Marca, Modelo, Año, Placas, Kilometraje,
   Servicio o falla), misma validación y mismo mensaje de WhatsApp a
   `https://wa.me/528711079931`. Solo se oscurecieron los estilos de los
   campos (fondo `#0d0e10`, foco rojo).
7. **Por qué / Confianza y ubicación**: SIN CAMBIOS de texto. Los 4 puntos
   siguen iguales (garantía 90 días o 5,000 km, refacciones con garantía de
   fabricante, nada sin autorización, entrega de lo reemplazado). La tarjeta
   de garantía quedó destacada visualmente como insignia (borde rojo +
   fondo con tinte rojo). Ubicación, dirección, teléfono, horario, mapa de
   Google Maps y botones, sin cambios.
8. **NUEVO — CTA final** (antes del footer): fondo rojo pleno con degradado
   oscuro, texto gigante blanco `¿Tu auto ya necesita servicio?`, botón
   blanco `Cotizar por WhatsApp` con pulso, `WOLF` en plata y eslogan.
9. **Footer y WhatsApp flotante**: sin cambios de contenido; solo se adaptaron
   al fondo oscuro. Siguen dirección, teléfono, horario y el botón flotante.
10. **Animaciones**: solo CSS + `IntersectionObserver` en el JS vanilla ya
    existente (clase `.reveal`, fade-up 16 px → 0 en 500 ms). Se respeta
    `prefers-reduced-motion`. Nada bloquea el scroll ni los clics a WhatsApp.
    Breakpoints existentes (640 px y 960 px) conservados.

### Datos confirmados usados (no inventar nada fuera de esto)

- Nombre: Taller Wolf. Giro: Servicio Automotriz, Monterrey, N.L.
- Eslogan: MECÁNICA QUE TE RESPALDA.
- Dirección: Burocratas 515, Colonia Burócratas del Estado, Monterrey, N.L.
- Teléfono / WhatsApp: 8711079931 → `https://wa.me/528711079931`.
- Horario: lunes a viernes 9am a 7pm, sábados 9am a 3pm.
- Garantía: 90 días o 5,000 km en mano de obra, lo que ocurra primero.
  Refacciones con garantía de su fabricante. Ningún trabajo adicional sin
  autorización previa del cliente.
- Logo: solo `taller-wolf-logo-limpio.png` (cabeza de lobo blanca sobre fondo
  negro, WOLF en plata/blanco). No recrearlo, no usar el lobo realista del
  video, no usar la versión con puntos blancos.

### Correcciones aplicadas vs el video v3

- Paso 1 es `Pides tu cotización`, NO `Frenos cotización` (error del video).
  Numeración 1, 2, 3, 4 sin duplicados.
- Tarjeta 9 completa: `Rotación y balanceo`, no cortada.
- Logo limpio real en hero, header, footer, mockup de celular y favicon;
  el lobo detallado/realista generado del video NO se usó.
- Las fotos de motor/frenos del video son ilustrativas; en la web real se
  sustituyeron por iconos SVG y paneles con degradado, no se presentan como
  fotos del taller.
- No se agregaron precios por servicio, años de experiencia, número de
  clientes, testimonios ni blog.

### Verificación realizada (2026-12-02)

- HTML parseado sin errores ni etiquetas sin cerrar (python `html.parser`).
- JS inline válido (`node --check`).
- Servido en local con `python3 -m http.server`: `index.html` 200
  (48 496 bytes), `taller-wolf-logo-limpio.png` 200.
- Contenido comprobado: 9 servicios, 4 pasos correctos, dirección, horarios,
  16 enlaces `wa.me/528711079931`, logo referenciado, sin testimonios ni
  precios inventados.

### Pendientes (no bloquean esta v3)

- Fotos reales del taller (ventana de fotos: sábado; el taller de momento
  trabaja en su casa). Al tenerlas, reemplazar los paneles de la sección
  `¿Qué necesita tu auto?` y valorar foto de fondo del hero.
- Al publicar: cambiar `og:image` (y la `image` del JSON-LD) por la URL
  completa del logo, ej. `https://test.tallerwolf.com/taller-wolf-logo-limpio.png`.
- Confirmar el pin del mapa.
- Publicación: `sites/` NO entra a la imagen de Docker de Reymen App ni se
  despliega con `deploy/update.sh` (ver `sites/README.md`); cada sitio se
  publica aparte. Para ver la v3 en `test.tallerwolf.com` hay que publicar
  esta carpeta en el host estático (nginx) que sirve ese subdominio.
