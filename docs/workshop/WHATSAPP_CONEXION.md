# Conectar el WhatsApp de Taller Wolf

Guía para Lance. Un paso a la vez: haz uno, comprueba lo que debes ver y sigue con el siguiente.

**Hoy todo está apagado.** El proveedor previsto es Twilio (decisión provisional). Falta que Reynol elija el número.

**Antes de importar el flujo en n8n**, pide al equipo técnico que primero aplique la migración de la base de datos y después instale el código nuevo de Reymen. Cuando te confirme ambos pasos, importa el flujo. Conserva la configuración de todos los negocios. BAJA y ALTA funcionan también sin dueño configurado. Para aceptar ALTA hace falta el Auth Token de Twilio.

## Reglas

- **Nunca pegues una clave en el chat**, ni con Claude ni con nadie, ni en una captura. Las claves van solo en n8n.
- Donde veas **⚠️ DETENERSE**, para y pregúntale a Reynol. Ese paso cobra, pide tarjeta o no se puede deshacer.
- **No uses el número que el taller ya tiene en WhatsApp.** Para pasarlo a Twilio hay que borrar esa cuenta de WhatsApp. Se usa un número nuevo.
- Si la pantalla no se parece a lo que dice aquí, no adivines: mándale a Claude una foto sin claves.

Los pasos, límites y costos se consultaron el **19 de diciembre de 2026**. Las páginas están al final.

---

## Parte A. Probar sin pagar

Al terminar, un mensaje desde tu celular aparecerá en la bandeja de **TEST**. No necesitas tarjeta ni número propio.

En esta parte **no sale nada** de Reymen: TEST no puede enviar WhatsApp. Es a propósito.

### Paso 1. Crea la cuenta de Twilio

1. Entra a `https://www.twilio.com/try-twilio`.
2. Llena tu nombre, correo y contraseña. Confirma tu correo y tu celular.

**Debes ver:** la página de inicio de Twilio, con el letrero de cuenta de prueba (Trial).

**Pasa si…**
- *Pide una tarjeta o dice «Upgrade»:* **⚠️ DETENERSE.** La cuenta de prueba no la necesita.
- *Ya pasaron 30 días:* la cuenta de prueba vence. Avísale a Claude.

### Paso 2. Abre la prueba de WhatsApp

Twilio presta un número compartido, solo para pruebas. Las cuentas de prueba nuevas lo abren así:

1. En el menú abre **Messaging**.
2. En **Popular channels** busca **WhatsApp** y toca **Try out WhatsApp**.
3. Si pide aceptar condiciones, acéptalas y toca **Continue**.

**Debes ver:** un número de Twilio, un código QR y un mensaje que empieza con `join`. **Anota ese número:** lo usarás en el paso 5.

**Pasa si…**
- *No aparece «Try out WhatsApp»:* tu cuenta usa la consola anterior (Legacy Console). Ahí se llama **Try WhatsApp**: acepta las condiciones y toca **Confirm**. El número es `+1 415 523 8886`.

### Paso 3. Une tu celular

1. Escanea el código con tu celular, o manda por WhatsApp la frase `join …` a ese número.

**Debes ver:** una respuesta de Twilio que dice que ya estás conectado.

**Pasa si…**
- *Deja de funcionar otro día:* la conexión dura 3 días. Manda otra vez la frase `join …`.

### Paso 4. Abre el flujo en n8n

1. Entra a n8n y crea un flujo nuevo.
2. En los tres puntos de arriba elige **Import from file**.
3. Elige `n8n/workflows/reymen-inbox-whatsapp-twilio.json`.

**Debes ver:** un flujo con varios cuadros. Uno se llama **Configuración**. Arriba dice **Inactive**.

**Pasa si…**
- *Ya hay un flujo con ese nombre para otros negocios:* no lo borres ni lo reemplaces. Avísale a Claude: dos copias activas chocan, porque usan la misma dirección.

### Paso 5. Llena el cuadro «Configuración»

Ábrelo con doble clic. Cambia solo lo que está entre comillas:

| Dónde | Qué pegas | De dónde sale |
|---|---|---|
| `reymenUrl` | `https://apptest.reymen.mx` | Es TEST. No uses la de producción |
| `n8nUrl` | La dirección de n8n, sin `/` al final | La barra del navegador |
| `twilioAccountSid` | Account SID | Página de inicio de Twilio |
| `twilioAuthToken` | Auth Token 🔑 | Página de inicio de Twilio, botón para mostrarlo |
| `whatsapp` | El número que anotaste en el paso 2, con `+` | En la consola anterior es `+14155238886` |
| `orgId` y `llave` 🔑 | ID y llave de conexión de Taller Wolf | En apptest: Admin → Clientes → Taller Wolf → botón de webhook |

Deja `dueno` y las plantillas vacíos.

🔑 = clave. Se pega aquí y en ningún otro lugar.

**⚠️ Cuidado con Executions.** n8n guarda ahí lo que pasó por el flujo, y en el cuadro «Configuración» **se ven las claves**. El flujo ya viene ajustado para no guardar las ejecuciones correctas, pero las que fallan sí se guardan.
- No mandes capturas de Executions sin tapar las claves.
- Solo debe entrar a n8n quien pueda ver esas claves.
- En los tres puntos → **Settings**, comprueba que **Save successful production executions** diga **Do not save**.

Guarda el cuadro y el flujo. Después actívalo con el interruptor de arriba.

**Debes ver:** el flujo dice **Active**.

**Pasa si…**
- *Dice que la dirección ya está en uso:* hay otra copia activa. Apaga la tuya y avísale a Claude.

### Paso 6. Dile a Twilio a dónde mandar los mensajes

La dirección que vas a pegar es `https://TU-N8N/webhook/reymen-twilio-entrante`, con la dirección de tu n8n.

1. En «Try out WhatsApp» abre la pestaña **Inbound**.
2. En **Auto-Reply settings** elige **Custom** y agrega la dirección como webhook, con **POST**.
3. Guarda.

En la consola anterior es **Sandbox settings → When a message comes in**.

**Debes ver:** la dirección guardada al recargar la página.

### Paso 7. Pruébalo

1. Desde tu celular, manda «Hola, es una prueba» al número del sandbox.
2. Abre apptest → **CRM → Inbox**.

**Debes ver:** tu mensaje, con la etiqueta de WhatsApp.

3. Abre **Agente IA**.

**Debes ver:** el canal WhatsApp en **Sugerir**. El asistente propone un texto y una persona decide si lo envía. Déjalo así.

**Pasa si…**
- *No aparece el mensaje:* envía otro mensaje con la hora actual y búscalo en la bandeja de Reymen. En n8n, **Executions** solo guarda los fallos. Si aparece uno a esa hora, revisa el motivo.
  - «Firma de Twilio inválida»: el Auth Token o `n8nUrl` no coinciden. Vuelve a copiarlos.
  - «no está en Configuración»: revisa el número en `whatsapp`.
  - Error `401`: el `orgId` o la `llave` están mal copiados.
- *Contestas desde el Inbox y dice «no enviado»:* es lo esperado. TEST no envía.
- *Twilio muestra una advertencia por la respuesta vacía:* ignórala si el mensaje sí llegó al Inbox.

### Paso 8. Apaga la prueba

1. En n8n, apaga el flujo. Debe decir **Inactive**.
2. En Twilio, borra la dirección del paso 6 y guarda.

**Qué no se puede probar así:** los avisos de citas. Usan plantillas propias, y el sandbox solo permite las de Twilio.

**⚠️ Ojo con el costo:** la cuenta de prueba incluye 100 mensajes de WhatsApp. En una cuenta de pago, los mensajes del sandbox **sí se cobran**.

---

## Parte B. Conectar el número real

**⚠️ DETENERSE antes de empezar.** Esta parte cobra. La autoriza Reynol, con el número ya elegido.

Reynol debe tener:
- Un número **nuevo** que reciba SMS o llamadas y que no esté en WhatsApp.
- Acceso de administrador a la cuenta de negocio de Meta del taller (Meta Business).
- El nombre que verán los clientes. Meta lo revisa.

### Paso 1. Pasa la cuenta de Twilio a pago

**⚠️ DETENERSE.** Pide tarjeta, dirección y un saldo inicial. Lo hace Reynol.

**Debes ver:** la cuenta ya no dice Trial.

### Paso 2. Registra el número

1. En Twilio abre **Messaging → Senders → WhatsApp senders** y crea uno nuevo.
2. Sigue las ventanas de Meta. Si preguntan por una cuenta de WhatsApp Business, crea una nueva ahí mismo.
3. Escribe el código que llega al número.

**Debes ver:** el número en la lista, con estado **Online**. Puede tardar unos minutos.

**Pasa si…**
- *Dice que el número ya está registrado (63110):* ya se usa en WhatsApp. **⚠️ DETENERSE.** No borres nada; hay que elegir otro.
- *No llega el código:* espera unos minutos y pide que te llamen.
- *Es un número mexicano y no lo acepta:* Twilio pide un `1` después de `+52` (`+521…`).
- *Meta pide verificar el negocio:* es gratis, pero puede tardar varias semanas.

### Paso 3. Configura n8n para producción

Repite los pasos 5 y 6 de la Parte A, con estos cambios:

- `reymenUrl`: `https://app.reymen.mx`.
- `whatsapp`: el número nuevo.
- `orgId` y `llave`: los de Taller Wolf en **producción**, no los de apptest.
- `dueno`: el WhatsApp de quien autoriza las citas.
- Crea la credencial «Twilio» con el Account SID y el Auth Token 🔑, y elígela en los **tres** cuadros de Twilio que envían: **enviar WhatsApp**, **responder al dueño** y **enviar aviso**.
- La dirección del paso 6 se pega en el número nuevo, no en el sandbox.

**Debes ver:** un mensaje de prueba entra al Inbox, y lo que contestas llega a tu celular.

**Pasa si…**
- *«Falta el secreto de Reymen»:* falta `secretoReymen`. Lo pone quien administra el servidor, directamente en n8n.
- *Error 63016:* pasaron más de 24 horas desde el último mensaje del cliente. WhatsApp ya no deja escribirle texto libre.
- *Error 63007:* Twilio no reconoce el número que envía. Avísale a Claude; puede ser el `1` de los números mexicanos.

---

## Parte C. Pedir las plantillas

WhatsApp solo deja escribirle primero a alguien con un texto aprobado. Los avisos de citas siempre lo usan.

Por cada plantilla de la lista del final:

1. En Twilio abre **Messaging → Content Template Builder** y elige **Create new**.
2. Copia el nombre, el idioma, el tipo y el texto **tal cual**, con sus renglones.
3. Pon los ejemplos que pide Meta.
4. Envíala a aprobación con categoría **Utility**.
5. Cuando esté aprobada, copia su código (empieza con `HX`) en n8n → **Configuración** → `plantillasCitas`, en el renglón con el mismo nombre.

**Debes ver:** estado **Approved**. Suele tardar entre 5 minutos y 24 horas.

**Pasa si…**
- *La rechazan:* no se puede editar una ya enviada. Pásale a Claude el motivo para redactar otra.
- *Meta la cambia a Marketing:* **⚠️ DETENERSE.** Puede costar distinto.

Para empezar bastan `wolf_appt_owner_link_es` y, si el dueño usa la app en inglés, `wolf_appt_owner_link_en`.

---

## Parte D. Encender los avisos

Lo hace quien administra el servidor, con permiso de Reynol. Se enciende **uno por uno**, y cada interruptor se puede volver a apagar solo. En TEST no sale nada aunque se enciendan.

**⚠️ DETENERSE: desde aquí se paga por mensaje.** Cada aviso que sale le cuesta al negocio: lo de Twilio más lo de Meta (ver «Cuánto cuesta»). Cada respuesta que llega también cuenta en Twilio. Reynol debe aprobarlo antes de cada interruptor.

| Orden | Interruptor | Qué hace |
|---|---|---|
| 1 | `WORKSHOP_WOLF_WHATSAPP_OWNER_ENABLED` ⚠️ | El dueño recibe cada solicitud nueva, con un enlace a la app |
| 2 | `WORKSHOP_WOLF_WHATSAPP_CUSTOMER_ENABLED` ⚠️ | El chat muestra la casilla del permiso. El cliente que la marque recibe los avisos de esa cita |
| 3 | `WORKSHOP_WOLF_WHATSAPP_DECISIONS_ENABLED` ⚠️ | El aviso del dueño lleva botones para autorizar o rechazar desde WhatsApp |

El primero necesita además `WORKSHOP_WOLF_OWNER_WHATSAPP` (el mismo número que `dueno`) y `WORKSHOP_WOLF_OWNER_USER_ID` (el usuario de Reymen que autoriza citas).

**Antes del segundo:** el taller debe aprobar el texto del permiso, y el aviso de privacidad debe decir que los avisos viajan por Twilio y WhatsApp ([propuesta por aprobar](AVISO_PRIVACIDAD_PROPUESTA.md)).

**Por qué el tercero va al final.** Un botón en WhatsApp decide sin pedir la contraseña de Reymen: quien tenga el teléfono desbloqueado puede tocarlo. El enlace, en cambio, pide iniciar sesión. Recomendamos empezar con el enlace.

Si se encienden los botones, cada uno:
- sirve para una sola solicitud, tal como estaba al mandar el aviso;
- solo funciona desde el número del dueño, aunque se reenvíe;
- vence a las 24 horas, o antes si llega la hora de la cita;
- deja de servir cuando alguien ya decidió, o si a esa persona le quitan el permiso.

Escribir «sí» o «autorizar» no decide nada: Reymen contesta con el enlace. «Proponer otra hora» también abre la app, porque hay que elegir un horario libre.

**Para comprobarlo:** pide una cita de prueba en el chat. El aviso sale en la siguiente vuelta del reloj de Reymen, que corre cada 5 minutos.

**Pasa si…**
- *No llega:* en n8n, **Executions** muestra los que fallaron. Lo más común es que falte una plantilla o que `dueno` no coincida. Si Twilio o n8n lo rechazan, Reymen lo reintenta durante unas dos horas y media.
- *La cita dice «No sabemos si el último aviso de WhatsApp le llegó al cliente»:* se cortó la conexión a la mitad. Reymen no lo repite, para no mandarlo dos veces. Escríbele tú con el botón de WhatsApp de la cita.
- *Mientras tanto:* la solicitud siempre está en la campana y en **Citas → Ver por autorizar**. WhatsApp es un extra.

**Si un cliente ya no quiere avisos:** responde BAJA o STOP. Su número queda en una lista y no recibe avisos de citas, recordatorios ni seguimientos por WhatsApp, aunque alguien vuelva a marcar la casilla con ese número.

**Si quiere volver a recibirlos:** debe escribir ALTA o START **desde su propio WhatsApp**. Nadie puede hacerlo por él desde Reymen. El equipo sí puede contestarle a mano.

---

## Cuánto cuesta

- **Twilio:** 0.005 USD por cada mensaje, enviado o recibido. Además, 0.001 USD por cada mensaje que termina como fallido.
- **Meta cobra aparte.** Desde el 1 de octubre de 2026 cobra las plantillas de utilidad también dentro de las 24 horas. Las respuestas de texto libre tienen 1,000 gratis al mes por número; después se cobran.
- **La tarifa de Meta para México no la pudimos confirmar.** Está en la lista de precios de Meta, que se descarga de su página. Reynol debe verla antes de aceptar.
- La página de precios de Twilio dice «vigente a septiembre de 2026» y todavía muestra gratis las plantillas dentro de las 24 horas. Meta dice lo contrario. Cuenta con que se cobran.

## ¿Twilio o la API de Meta directa?

Con Twilio, Reymen ya tiene el flujo hecho y los mensajes, plantillas y errores se ven en un solo lugar; a cambio, cobra 0.005 USD por mensaje además de Meta. La API de Meta (Cloud API) evita ese cargo y permite probar con un número gratis sin registrar forma de pago, pero habría que construir otro flujo en n8n y administrar la app, los permisos y las claves en Meta. Nuestra recomendación es empezar con Twilio. Cambiar después no toca las citas ni la bandeja: solo el flujo de n8n.

---

## Textos de las plantillas

Salen del código (`src/lib/workshop/appointment-whatsapp.ts`); una prueba revisa que sean iguales.

**wolf_appt_owner_link_es** · idioma Spanish (MEX) · tipo Text

```text
Nueva solicitud de cita en Taller Wolf
Cliente: {{1}}
Fecha: {{2}}
Motivo: {{3}}
Ábrela para autorizarla, proponer otra hora o rechazarla: {{4}}
Todavía no está confirmada.
```

Ejemplos para la revisión: `{{1}}` = Cliente de ejemplo; `{{2}}` = lunes, 7 de diciembre de 2026, 9:00 a.m.; `{{3}}` = Ruido al frenar; `{{4}}` = https://app.reymen.mx/portal/appointments/ejemplo

**wolf_appt_owner_link_en** · idioma English (US) · tipo Text

```text
New appointment request at Taller Wolf
Customer: {{1}}
Date: {{2}}
Reason: {{3}}
Open it to approve it, suggest another time or decline it: {{4}}
It is not confirmed yet.
```

Ejemplos para la revisión: `{{1}}` = Sample customer; `{{2}}` = Monday, December 7, 2026 at 9:00 AM; `{{3}}` = Noise when braking; `{{4}}` = https://app.reymen.mx/portal/appointments/ejemplo

**wolf_appt_owner_buttons_es** · idioma Spanish (MEX) · tipo Quick reply

```text
Nueva solicitud de cita en Taller Wolf
Cliente: {{1}}
Fecha: {{2}}
Motivo: {{3}}
Responde con un botón o ábrela en la app: {{4}}
Todavía no está confirmada.
```

Botones (texto → ID): «Autorizar» → `{{5}}`, «Proponer otra hora» → `{{6}}`, «Rechazar» → `{{7}}`

Ejemplos para la revisión: `{{1}}` = Cliente de ejemplo; `{{2}}` = lunes, 7 de diciembre de 2026, 9:00 a.m.; `{{3}}` = Ruido al frenar; `{{4}}` = https://app.reymen.mx/portal/appointments/ejemplo; `{{5}}` = ejemplo-a; `{{6}}` = ejemplo-p; `{{7}}` = ejemplo-r

**wolf_appt_owner_buttons_en** · idioma English (US) · tipo Quick reply

```text
New appointment request at Taller Wolf
Customer: {{1}}
Date: {{2}}
Reason: {{3}}
Reply with a button or open it in the app: {{4}}
It is not confirmed yet.
```

Botones (texto → ID): «Approve» → `{{5}}`, «Suggest a time» → `{{6}}`, «Decline» → `{{7}}`

Ejemplos para la revisión: `{{1}}` = Sample customer; `{{2}}` = Monday, December 7, 2026 at 9:00 AM; `{{3}}` = Noise when braking; `{{4}}` = https://app.reymen.mx/portal/appointments/ejemplo; `{{5}}` = ejemplo-a; `{{6}}` = ejemplo-p; `{{7}}` = ejemplo-r

**wolf_appt_approved_es** · idioma Spanish (MEX) · tipo Text

```text
Taller Wolf confirmó tu cita para el {{1}}
Es tu horario de llegada y no garantiza atención inmediata.
Para no recibir avisos de tus citas, responde BAJA.
```

Ejemplos para la revisión: `{{1}}` = lunes, 7 de diciembre de 2026, 9:00 a.m.

**wolf_appt_approved_en** · idioma English (US) · tipo Text

```text
Taller Wolf confirmed your appointment for {{1}}
This is your arrival time and does not guarantee immediate service.
To stop receiving appointment updates, reply STOP.
```

Ejemplos para la revisión: `{{1}}` = Monday, December 7, 2026 at 9:00 AM

**wolf_appt_proposed_es** · idioma Spanish (MEX) · tipo Text

```text
Taller Wolf te propone otra hora para tu cita: {{1}}
Todavía no está confirmada. Para aceptarla, abre el chat de tallerwolf.com en el mismo navegador donde la pediste, o responde a este mensaje.
Para no recibir avisos de tus citas, responde BAJA.
```

Ejemplos para la revisión: `{{1}}` = lunes, 7 de diciembre de 2026, 9:00 a.m.

**wolf_appt_proposed_en** · idioma English (US) · tipo Text

```text
Taller Wolf suggests another time for your appointment: {{1}}
It is not confirmed yet. To accept it, open the chat at tallerwolf.com in the browser you used to request it, or reply to this message.
To stop receiving appointment updates, reply STOP.
```

Ejemplos para la revisión: `{{1}}` = Monday, December 7, 2026 at 9:00 AM

**wolf_appt_rejected_es** · idioma Spanish (MEX) · tipo Text

```text
Taller Wolf no puede recibirte el {{1}}
Puedes pedir otro horario en tallerwolf.com.
Para no recibir avisos de tus citas, responde BAJA.
```

Ejemplos para la revisión: `{{1}}` = lunes, 7 de diciembre de 2026, 9:00 a.m.

**wolf_appt_rejected_en** · idioma English (US) · tipo Text

```text
Taller Wolf can’t see you on {{1}}
You can request another time at tallerwolf.com.
To stop receiving appointment updates, reply STOP.
```

Ejemplos para la revisión: `{{1}}` = Monday, December 7, 2026 at 9:00 AM

**wolf_appt_rescheduled_es** · idioma Spanish (MEX) · tipo Text

```text
Taller Wolf cambió tu cita: ahora es el {{1}}
Si no te queda bien, responde a este mensaje.
Para no recibir avisos de tus citas, responde BAJA.
```

Ejemplos para la revisión: `{{1}}` = lunes, 7 de diciembre de 2026, 9:00 a.m.

**wolf_appt_rescheduled_en** · idioma English (US) · tipo Text

```text
Taller Wolf changed your appointment: it is now {{1}}
If it doesn’t work for you, reply to this message.
To stop receiving appointment updates, reply STOP.
```

Ejemplos para la revisión: `{{1}}` = Monday, December 7, 2026 at 9:00 AM

**wolf_appt_cancelled_es** · idioma Spanish (MEX) · tipo Text

```text
Taller Wolf canceló tu cita del {{1}}
Puedes pedir otro horario en tallerwolf.com.
Para no recibir avisos de tus citas, responde BAJA.
```

Ejemplos para la revisión: `{{1}}` = lunes, 7 de diciembre de 2026, 9:00 a.m.

**wolf_appt_cancelled_en** · idioma English (US) · tipo Text

```text
Taller Wolf cancelled your appointment on {{1}}
You can request another time at tallerwolf.com.
To stop receiving appointment updates, reply STOP.
```

Ejemplos para la revisión: `{{1}}` = Monday, December 7, 2026 at 9:00 AM

**wolf_appt_scheduled_es** · idioma Spanish (MEX) · tipo Text

```text
Tu cita en Taller Wolf quedó programada para el {{1}}
Todavía no está confirmada.
Para no recibir avisos de tus citas, responde BAJA.
```

Ejemplos para la revisión: `{{1}}` = lunes, 7 de diciembre de 2026, 9:00 a.m.

**wolf_appt_scheduled_en** · idioma English (US) · tipo Text

```text
Your appointment at Taller Wolf is scheduled for {{1}}
It is not confirmed yet.
To stop receiving appointment updates, reply STOP.
```

Ejemplos para la revisión: `{{1}}` = Monday, December 7, 2026 at 9:00 AM

---

## Páginas consultadas (19 de diciembre de 2026)

- Cuenta de prueba: <https://www.twilio.com/docs/usage/trials>, <https://www.twilio.com/docs/usage/trials/try-out-whatsapp>
- Sandbox: <https://www.twilio.com/docs/whatsapp/sandbox>, <https://www.twilio.com/docs/api/errors/63015>
- Registrar el número: <https://www.twilio.com/docs/whatsapp/self-sign-up>, <https://www.twilio.com/docs/whatsapp/register-senders-using-api>, <https://www.twilio.com/docs/api/errors/63110>
- Ventana de 24 horas y plantillas: <https://www.twilio.com/docs/api/errors/63016>, <https://www.twilio.com/docs/content/twilio-quick-reply>
- Firma de los mensajes: <https://www.twilio.com/docs/usage/webhooks/webhooks-security>
- Precios: <https://www.twilio.com/en-us/whatsapp/pricing>, <https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/>, <https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages>
- API de Meta: <https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started>

No pudimos leer el artículo de ayuda de Twilio sobre el cambio de precios de octubre de 2026: su página no mostró el texto.
