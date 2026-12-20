# Trabajo pendiente

- [x] (19 dic 2026, ver PROGRESS) C4: avisos de citas por WhatsApp, respuesta del dueño y casilla del permiso, construidos y apagados.
- [ ] Conectar WhatsApp con [WHATSAPP_CONEXION.md](WHATSAPP_CONEXION.md): falta que Reynol elija el número, apruebe el gasto y vea la tarifa de Meta para México.
- [ ] Antes de encender los avisos al cliente: aprobar con el taller el texto del permiso y mencionar a Twilio y WhatsApp en el aviso de privacidad.
- [ ] Antes de activar las citas del chat en producción: conservar `WORKSHOP_WOLF_CHAT_BOOKING_ENABLED` y `WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS` en `deploy/render-wolf-production.py`. Lo mismo con las variables `WORKSHOP_WOLF_WHATSAPP_*` y `WORKSHOP_WOLF_OWNER_*` cuando se enciendan los avisos.
- [ ] Mensualidad: Lance corre la Parte A de [MENSUALIDAD_GUIA.md](MENSUALIDAD_GUIA.md) (solo lectura) y con eso se decide si hace falta crear precios.
- [ ] Antes de reemplazar cualquier precio de Stripe ya ligado a un plan: corregir H1 de [MENSUALIDAD_HALLAZGOS.md](MENSUALIDAD_HALLAZGOS.md). Los pagos de quienes tienen el precio anterior dejarían de registrarse. Después, H2 a H5.
- [ ] Mensualidad de Wolf: falta que Reynol defina monto, IVA, fecha de inicio, forma de pago y módulos.
- [ ] Definir con Reynol cuánto tiempo se conservan solicitudes, chats y fotos, y después construir el borrado. El aviso de privacidad ya no promete plazos (19 dic 2026); hoy nada se borra de forma automática. El reloj de automatizaciones puede hacerlo.
- [ ] El buzón `ricardo@tallerwolf.com` debe existir antes de publicar el aviso (guía: CORREO-TALLERWOLF.md).

- [x] (3 dic 2026, ver PROGRESS) Desarrollar «Compartir antes y después» desde la orden: seleccionar fotos de recepción, reparación o refacciones y resultado final; agregar descripciones breves; generar un documento con logo de Wolf, vehículo, placa, servicio y etiquetas Antes / Después; permitir revisarlo, descargarlo y compartirlo por WhatsApp. Mantener las fotos originales privadas y validar permisos por organización. El envío automático queda sujeto a la integración de WhatsApp.

- [ ] Configurar correo corporativo con dominio `@tallerwolf.com`: definir proveedor y dirección de correo con el taller, crear el buzón, configurar MX/SPF/DKIM/DMARC en DNS y verificar envío y recepción.

- [ ] Validar la web v8 y su formulario CRM en navegador contra el dominio de test; confirmar aviso legal, DNS y TLS antes de publicar `tallerwolf.com`.
- [x] (3 dic 2026: consentimiento, endpoints n8n y bitácora; falta plantilla Meta y prueba real) Implementar reglas e historial de mantenimiento estructurados, vista de recomendaciones para mecánicos y salida idempotente a n8n con consentimiento verificado.
- [x] (3 dic 2026, ver PROGRESS) Conciliar costo real de refacciones consumidas con compras/inventario y mostrar utilidad final por orden separada de la estimada en cotización.
- [ ] Simplificar captura operativa para personal con poca experiencia digital: pasos guiados de recepción, diagnóstico, trabajo y entrega; probarlos con mecánicos.

- [x] Copiar y auditar la especificación.
- [x] Crear esquema inicial, migración y registro del módulo.
- [x] Crear ruta protegida y etiquetas español/inglés.
- [x] Crear vehículo de un Customer del CRM y borrador de cotización con cálculo neto/IVA.
- [x] Validar migración y el flujo vehículo/cotización con PostgreSQL desechable; probar IDOR de cliente entre organizaciones.
- [x] Ampliar las pruebas de IDOR a órdenes, inventario, compras, caja y archivos; verificar reintento concurrente de línea adicional.
- [x] Recepción, diagnóstico, checklist y fotos privadas en flujo básico.
- [x] Folios transaccionales, emisión, vigencia y PDF de cotización sin costos.
- [x] Aprobación y conversión única a orden; líneas adicionales con autorización, cargo e inventario transaccionales e idempotentes.
- [x] Inventario derivado, compras y caja en transacciones, sin stock negativo en el flujo de orden.
- [x] Pagos, crédito explícito, entrega inmutable e historial paginado de vehículo.
- [x] Panel con balance e ingresos del día calculados de caja.
- [x] PDF de orden, solicitud de factura, vigencia/garantía, datos de próximo servicio y catálogo editable de servicios provisionales. Los recordatorios automáticos son de la fase siguiente.
- [ ] Landing bilingüe y conexión a CRM implementadas con compuerta cerrada; falta el logotipo limpio verificable y la validación del flujo real en navegador antes de publicarla.
- [ ] Pruebas de aceptación y revisión de seguridad antes de activar `WORKSHOP` en producción.
- [ ] El mecánico puede deducir el saldo probando importes en el aviso de pago ("El pago supera el saldo pendiente", `reportWorkshopPayment`); limitar intentos o no distinguir el rechazo.
