# Aviso de privacidad: cambio propuesto

> **POR APROBAR. No está publicado.** Lo deben revisar Reynol y el taller, de preferencia con su asesor legal. La página `privacidad.html` no se cambió.

Hace falta antes de encender los avisos de citas por WhatsApp al cliente (`WORKSHOP_WOLF_WHATSAPP_CUSTOMER_ENABLED`). Hoy el aviso menciona a Meta si el cliente elige WhatsApp, pero no a Twilio ni estos avisos.

## 1. En «Para qué los usamos», después de los recordatorios

**Español**

> Si marcas la casilla opcional al pedir tu cita, también te avisaremos por WhatsApp si el taller la confirma, la cambia o la cancela. Ese permiso vale solo para esa cita. Puedes responder BAJA en cualquier momento y dejaremos de enviarte avisos automáticos a ese número. Si después quieres recibirlos otra vez, escríbenos ALTA desde ese mismo número.

**English**

> If you tick the optional box when requesting your appointment, we will also send you a WhatsApp message if the shop confirms, changes or cancels it. That permission covers only that appointment. You can reply STOP at any time and we will stop sending automatic messages to that number. If you want them again later, text START from the same number.

## 2. En «Con quién se comparten», después de la frase sobre Meta

**Español**

> Para enviar y recibir mensajes de WhatsApp usamos a Twilio, que procesa tu número y el contenido del mensaje por cuenta del Taller y lo entrega a través de WhatsApp, de Meta.

**English**

> To send and receive WhatsApp messages we use Twilio, which processes your number and the message content on the Shop’s behalf and delivers it through WhatsApp, by Meta.

## 3. En «Cuánto tiempo los conservamos»

**Español**

> Si respondes BAJA, guardamos tu número en una lista para no volver a escribirte de forma automática.

**English**

> If you reply STOP, we keep your number on a list so we do not message you automatically again.

## Por decidir

| Cómo se dejó | ¿Lo cambias o lo dejas así? |
|---|---|
| Se nombra a Twilio y a Meta | ¿Así, o «proveedores de mensajería»? Recomendamos nombrarlos |
| No se dice en qué país procesan los datos | Debe revisarlo el asesor legal |
| La lista de bajas no tiene fecha de borrado | ¿Así? Borrarla haría que esa persona volviera a recibir avisos |

Al aprobarlo: cambiar `sites/taller-wolf/herramientas/paginas-v8.js`, su fecha y la versión del aviso en `src/lib/workshop/web-chat.ts`.
