# Taller Wolf · Landing page

Una sola página estática: `index.html` (HTML, CSS y JS en el mismo archivo, sin dependencias ni backend).

## Archivos
- `index.html` — la página completa (diseño v4 = video v3, desde el 2 dic 2026; ver `CHANGES.md`).
- `img/` — imágenes tomadas del video v3 (portada, disco de freno, lobo del cierre).
- `CHANGES.md` — registro de cambios para Codex y Claude: qué se tocó, por qué y qué falta.
- `taller-wolf-logo-limpio.png` — el logo oficial, tal cual (800×825, fondo negro). La página es de fondo oscuro
  (v3) y muestra el logo como placa negra con esquinas redondeadas en el encabezado, la portada y el pie; también es el
  ícono de la pestaña y la vista previa al compartir (Open Graph).

## Probar en tu computadora
```bash
cd taller-wolf
python3 -m http.server 8080
```
Abre http://localhost:8080. También funciona abriendo `index.html` con doble clic, pero el mapa se ve mejor desde el
servidor local.

Para verla como celular: en Chrome, F12 → ícono de dispositivo (Ctrl+Shift+M).

## Al publicarla
En `<head>`, cambia `og:image` (y la `image` del bloque JSON-LD) por la URL completa del logo, por ejemplo
`https://tu-dominio.mx/taller-wolf-logo-limpio.png`, para que WhatsApp y Facebook muestren el logo al compartir.

## Estado (2 dic 2026)
- **Diseño v4 aplicado:** igual al video v3, con sus imágenes (incluido el lobo realista, por decisión de Reynol). Ver `CHANGES.md`.
- **Diseño v3 aplicado** (ver `CHANGES.md`): fondo oscuro negro/blanco/plata/rojo, WOLF gigante en plata en el hero, sección interactiva `¿Qué necesita tu auto?`, mockup de celular con chat de WhatsApp en los pasos, CTA final rojo y animaciones al scroll. Editado sobre el archivo existente, no reconstruido desde cero.
- Lista: fondo oscuro, logo real (`taller-wolf-logo-limpio.png`, sin modificar), 9 servicios, horario lun–vie 9–19 y sáb 9–15, formulario que arma el mensaje de WhatsApp al 871 107 9931.
- Pendiente: dominio y publicación (cambiar `og:image` a URL completa), confirmar el pin del mapa, fotos reales del taller, y la propuesta de piezas de marca con Higgsfield (logo animado; sin fotos de IA presentadas como del taller).
- Estado previo (23 nov 2026): en pausa mientras se trabaja con Grupo Carvallo.
