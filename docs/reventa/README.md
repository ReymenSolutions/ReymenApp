# Reymen Reventa

Módulo para revender productos por Facebook Marketplace y en el mercado. Está pensado para el celular de una usuaria con poca experiencia en sistemas: toma una foto, dice cuánto le costó, ve un precio explicado y registra la venta en dos toques.

- **Ruta:** `/portal/reventa`. Ficha de producto: `/portal/reventa/producto/<id>`.
- **Módulo comercial:** `RESALE` (enum `PlatformModule`). Se activa en Admin → organización → Módulos.
- **Roles:** OWNER, ADMIN, SUPER_ADMIN y MANAGER. Los costos solo los ven esos roles.
- **Estado:** construido y probado en local. Va a TEST; no se ha desplegado a producción.

## Fuentes

| Archivo | Qué es |
|---|---|
| [reymen-reventa-prompt.md](reymen-reventa-prompt.md) | Prompt original, con las reglas y los criterios de aceptación |
| [reymen-reventa-spec-tecnica-marketplace-precios.md](reymen-reventa-spec-tecnica-marketplace-precios.md) | Especificación técnica |
| [reymen-reventa-prototipo.html](reymen-reventa-prototipo.html) | Prototipo visual móvil |

## Documentos

- [ARCHITECTURE.md](ARCHITECTURE.md): capas, archivos y flujo de datos.
- [DATABASE.md](DATABASE.md): tablas, restricciones y migración.
- [PRICING_RULES.md](PRICING_RULES.md): motor de precios, reglas duras y validador.
- [UX.md](UX.md): pantallas y decisiones de experiencia.
- [TASKS.md](TASKS.md): pendientes.
- [PROGRESS.md](PROGRESS.md): estado real, con lo que funciona, lo parcial, lo pendiente y lo bloqueado.
- [DECISIONS.md](DECISIONS.md): decisiones tomadas y sus motivos.
- [HANDOFF.md](HANDOFF.md): cómo continuar, probar y desplegar.

## Reglas que no se negocian

1. No se inventan precios, costos, productos, clientes, ventas, métricas ni integraciones.
2. El costo, el piso y la ganancia son datos internos. Nunca salen en descripciones, mensajes al cliente ni respuestas sugeridas. Lo garantiza el validador del backend, no la buena voluntad de un modelo.
3. Sin scraping, sin bots y sin contraseñas de Facebook. Marketplace funciona de forma asistida: la usuaria copia y pega, y guarda el enlace.
4. No hay IA simulada. Las respuestas sugeridas salen de plantillas fijas, y así se indica en el código y en la interfaz.
5. Un producto sin precio aprobado no se ofrece ni se aparta.
