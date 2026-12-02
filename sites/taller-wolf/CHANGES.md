# Taller Wolf · Cambios de la landing

Archivo de registro para que Codex, Claude y cualquier agente que trabaje en este
sitio sepan qué se cambió, dónde y por qué. Leer antes de editar `index.html`.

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
