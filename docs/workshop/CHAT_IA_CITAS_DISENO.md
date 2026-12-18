# Chat web y WhatsApp para citas de llegada

18 de diciembre de 2026 · PASA (revisión documental). Propuesta para Wolf, desactivada por defecto. NO PROBADO en ejecución. FALTA construir y decidir el plazo de respuesta.

## Recorrido propuesto

1. En web o WhatsApp, el cliente indica nombre, teléfono, motivo, vehículo cuando corresponda y fecha deseada. Mostrar aviso de privacidad y registrar autorización para mensajes de la solicitud. Resolver «mañana» en la zona del taller y repetir fecha completa y hora al cliente antes de enviar. Si hay ambigüedad, preguntar. Ofrecer solo opciones de getArrivalSlots. La recepción ocupa 30 minutos y no garantiza el inicio de la reparación.
2. Al aceptar el cliente, validar otra vez disponibilidad y límites del plan. En una transacción crear lead de CRM, Appointment SCHEDULED, solicitud PENDIENTE y aviso en cola. Responder «Recibimos tu solicitud para el [fecha] a las 17:00. Falta que el taller la autorice». Mostrar el estado en web. No anunciar confirmación ni disparar recordatorios.
3. En operación autorizada, avisar al WhatsApp verificado del dueño. «Juan quiere cita mañana [fecha] a las 17:00 — Autorizar / Proponer otra hora / Rechazar». Ofrecer botones si el canal los admite o enlace a la ficha autenticada. La ficha permite decidir aunque falle el aviso.
4. **Autorizar** verifica identidad, versión, vigencia y disponibilidad bajo bloqueo, excluyendo la propia reserva. Guardar AUTORIZADA y CONFIRMED juntos y encolar una única confirmación al cliente tras la transacción. Si falla la entrega, mostrar «Confirmada, aviso pendiente» al dueño y reintentar solo el aviso.
5. **Proponer otra hora** abre opciones disponibles al dueño. Tras su selección, mover la reserva provisional de forma atómica, liberar la anterior y pasar a PROPUESTA. Si falla el cambio, conservar el horario previo. El cliente puede aceptar, pedir otra opción o desistir. Al aceptar vuelve a PENDIENTE con nueva versión y el dueño autoriza expresamente la hora definitiva. Informar esta doble revisión en la ficha.
6. **Rechazar** pasa a RECHAZADA y CANCELLED, libera el espacio y ofrece otras horas. Si el cliente desiste, registrar RETIRADA y cancelar. Si nadie responde antes del vencimiento, pasar a VENCIDA y CANCELLED, liberar y avisar que puede solicitar otra fecha. Nunca confirmar por silencio. Reynol define plazo del dueño, plazo de contrapropuesta y manejo fuera de horario. Bloquear activación sin plazos definidos. No prolongar la reserva más allá de la llegada.

## Qué se reutiliza y qué cambia

- docs/workshop/APPOINTMENTS.md y docs/appointments/AUDIT_2026-12-04.md describen la agenda única. src/app/api/workshop/public/appointments/route.ts y src/lib/workshop/arrival-booking.ts ya permiten reservar. bookArrival crea Lead con phoneKey, consentimiento y doNotContact, además de Appointment con requestKey y payloadHash. Extender la transacción para ambos canales, distinguir origen WhatsApp y conservar las restricciones de contacto. No fusionar identidades solo por teléfono. Ante reenvío idéntico devolver la misma solicitud y ante contenido distinto con igual clave devolver conflicto.
- src/actions/appointments.ts bloquea horarios SCHEDULED y CONFIRMED. Integrar la decisión en Agenda y AppointmentDetail. Proteger también updateAppointmentStatus y rescheduleAppointment en servidor contra confirmación o cambio directo que omita la revisión. En src/app/api/v1/appointments/due-reminders/route.ts se consultan ambos estados. Para citas vinculadas exigir AUTORIZADA y CONFIRMED antes de seleccionar y antes de despachar. Conservar comportamiento previo en otros negocios y citas sin solicitud.
- src/actions/whatsapp-assistant.ts administra configuración y número. Cambiar el número no conecta una cuenta. En n8n/workflows existen entradas reymen-inbox-meta y reymen-inbox-whatsapp-twilio, acciones reymen-action-message y reymen-action-notify y seguimiento reymen-followups-whatsapp. Revisar formatos y reutilizar transporte solo tras validar proveedor, firma y permisos. Desactivar seguimientos genéricos para estas solicitudes. La aplicación conserva la autoridad sobre estados.
- docs/ai-agents/25_MODOS_LIA_Y_CANALES.md distingue asistencia y autonomía. Empezar con botones, reglas locales y textos ES/EN. Una IA opcional solo extraería intención y campos con validación estricta. Sin acceso a herramientas de confirmación, credenciales ni historial completo. Ante incertidumbre o petición humana derivar a la bandeja. El modo automático tampoco autoriza citas.

## Persistencia y seguridad propuestas

| Registro nuevo | Campos y garantías |
|---|---|
| SolicitudCita | organizationId, appointmentId único por organización, canal, conversación, clave de petición, huella, estado, versión, vencimiento UTC y zona. Obtener leadId de la cita. |
| EventoSolicitud | Organización, solicitud, versión, actor, acción, hora anterior y nueva, fecha UTC y motivo mínimo. Historial de solo anexado. |
| EntradaCanal | Organización, canal, cuenta verificada e identificador externo únicos en conjunto. Deducir organización del destino registrado en servidor. |
| SalidaCanal | Organización, solicitud, versión, tipo, destinatario, estado, intentos y próxima ejecución. Unicidad por evento y destinatario. Revalidar estado antes de despachar y conciliar entregas inciertas. |

Validar la firma del proveedor sobre el contenido original según su protocolo antes de procesar. Rechazar orígenes no registrados, repeticiones y eventos caducados. Autenticar también el salto desde n8n. Aplicar límites por origen, teléfono y organización. Filtrar consultas y relaciones por organización y entorno. No confiar en identificadores suministrados por el chat.

Vincular cada acción a organización, dueño activo, solicitud, versión, decisión y vencimiento con identificador opaco de un uso. Verificar remitente registrado y exigir sesión del dueño para decidir si la identidad no es suficiente. Un GET solo muestra la ficha. Procesar decisiones por POST protegido, con actualización condicionada al estado y versión. Si compiten autorización y vencimiento, solo una transición gana. Invalidar botones anteriores. Minimizar datos en avisos y registros, enmascarar teléfonos y acordar retención. Separar consentimiento operativo de publicidad y respetar bajas.

## Prueba gratuita y decisiones

TEST nunca envía hacia afuera. Usar datos ficticios, reloj controlado, buzones locales para dueño y cliente, entradas firmadas simuladas y adaptador sin red. Bloquear salida en infraestructura y procesos en segundo plano, sin n8n remoto, API de IA, WhatsApp real ni créditos. Comprobar ambos canales, mensajes duplicados, dos clientes por horario, rechazo, propuesta, silencio, firma falsa, dueño revocado, cruce de organizaciones, fallo de entrega y recordatorios prematuros. Exigir cero tráfico externo y una sola confirmación tras autorización.

Preguntas para Reynol antes de activar el piloto.

- ¿Qué número y proveedor de WhatsApp se usarían? ¿Qué teléfono del dueño se verificará por un canal privado y quién puede suplirlo?
- ¿Cuánto esperar al dueño y al cliente? ¿Cuenta el horario cerrado? ¿Desea un aviso previo al vencimiento y la segunda autorización tras una propuesta?
- ¿Acepta comenzar con reglas sin costo? Si requiere IA, ¿hay un modelo local autorizado y equipo disponible? ¿Qué datos se pueden procesar y por cuánto tiempo?
- ¿Qué canal acepta para avisar a clientes web sin permiso de WhatsApp? Hasta decidir, mostrar estado en la sesión web privada.

Mensajería, plantillas, número, proveedor, alojamiento adicional e inferencia externa son costos posibles. Cada uno **requiere aprobación**. No se presupone contrato ni tarifa.
