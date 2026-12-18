# Guion de prueba en TEST: de la solicitud web a la entrega

Para: Lance. Fecha: 18 de diciembre de 2026.

Este guion recorre el flujo completo de Taller Wolf en el ambiente de PRUEBA:

- sitio web: https://test.tallerwolf.com
- sistema: https://apptest.reymen.mx

Haz **un bloque a la vez**. Cada bloque dice qué abrir o tocar, qué debes ver, cuándo **pasa** y qué captura mandar. Si un bloque no pasa, detente, manda la captura y anota la hora: no sigas al siguiente.

Al final de cada bloque aparece entre paréntesis el archivo del código de donde sale lo que describe. Es para Reynol; tú no lo necesitas.

---

## Antes de empezar (léelo una vez)

- **Primero Reynol, antes de que Lance envíe cualquier solicitud.** Reynol confirma tres cosas: que test.tallerwolf.com manda el formulario a la app de TEST (comando de solo lectura de docs/workshop/SOLICITUD_307_DIAGNOSTICO.md, rama claude/wolf-solicitud-307), que TEST está aislado de producción, y que las salidas siguen bloqueadas: sin llaves de correo, push, WhatsApp, n8n ni IA de pago, y con la única excepción de correo, TEST_EMAIL_ALLOWLIST, revisada (docs/AMBIENTE-PRUEBA.md). **Si alguna de las tres no se puede acreditar, no se empieza.**
- **TEST no envía nada hacia afuera.** No manda correos, WhatsApp ni mensajes automáticos (docs/AMBIENTE-PRUEBA.md). Aun así, **no toques los botones verdes o azules que dicen «WhatsApp» o «Enviar por WhatsApp»**: abren *tu* WhatsApp con un mensaje listo, y eso sí saldría de tu teléfono.
- **Usa solo estos datos ficticios.** No escribas datos de clientes reales.

  | Campo | Valor |
  |---|---|
  | Nombre | Cliente Prueba Lance |
  | Teléfono | 5550001218 |
  | Marca / Modelo / Año | Nissan / Versa / 2018 |
  | Placas | PRB1218 |
  | Kilometraje | 85000 |
  | Servicio o falla | PRUEBA LANCE: rechinan los frenos al frenar |
  | Precio de prueba | $1,000.00 neto (no es un precio real del taller) |

- **Fotos:** toma fotos de algo neutro (una pared, una caja, una llanta sin placa). Sin personas, sin placas reales, sin documentos.
- **Capturas:** antes de mandar una captura, revisa que no se vean contraseñas, tu correo ni teléfonos reales. Si el navegador pide usuario y contraseña para el sitio, escríbelos, pero que no salgan en ninguna captura.
- **Cuenta:** entra a apptest.reymen.mx con tu usuario de Taller Wolf con rol de administrador (Owner o Admin). Con otro rol no aparecen los botones de precios, cobro ni «Cotizar» (src/app/(portal)/portal/workshop/page.tsx, constante TABS y `canManageFinancials`).
- **Celular o computadora:** cualquiera sirve. El paso de fotos es más cómodo en el celular.

---

## Parte 1. La solicitud desde el sitio web

### Bloque 1. Abrir el formulario

- **Abre:** https://test.tallerwolf.com/cotizar.html
- **Debes ver:** el título «Cotiza tu servicio» y un formulario con Nombre, Teléfono / WhatsApp, Marca, Modelo, Año, Placas (opcional), Kilometraje (opcional) y «Servicio o falla que reporta».
- **Pasa si:** la página carga completa, sin mensajes de error.
- **Captura:** la parte de arriba del formulario, todavía vacío.

(sites/taller-wolf/v8/cotizar.html)

### Bloque 2. Llenar el formulario

- **Toca y escribe:** los datos de la tabla de arriba. En Marca escribe «Nissan» o elígela de la lista; en Modelo, «Versa».
- Marca la casilla «Leí y acepto el aviso de privacidad y los términos y condiciones». La de recordatorios de mantenimiento es opcional: déjala sin marcar.
- **No toques** «Escribir por WhatsApp».
- **Debes ver:** los campos sin letras rojas de error.
- **Pasa si:** ningún campo marca error al salir de él.
- **Captura:** el formulario lleno (los datos son ficticios, se pueden ver).

(sites/taller-wolf/v8/cotizar.html; validaciones en sites/taller-wolf/v8/assets/app.js, función `check`)

### Bloque 3. Enviar la solicitud (la prueba que antes falló)

El 26 de noviembre, al enviar, el sitio mostró un error aunque la solicitud sí llegó. Este bloque comprueba que ya no pase.

- **Antes de tocar:** espera al menos 3 segundos desde que abriste la página. Si envías muy rápido el sitio pide «Intenta de nuevo en unos segundos» y no envía nada (es su protección contra robots).
- **Toca:** el botón rojo «Enviar solicitud». **Anota la hora exacta (hora y minuto).**
- **Debes ver:** primero «Enviando solicitud…» y después una tarjeta con «✓ Solicitud enviada», el texto «Recibimos los datos de tu vehículo y el servicio que necesitas. Taller Wolf se pondrá en contacto contigo.» y el botón «Cotizar de nuevo».
- **Pasa si:** aparece la tarjeta «Solicitud enviada».
- **NO pasa si** aparece cualquiera de estos textos:
  - «No pudimos confirmar el envío. Es posible que ya haya llegado…» (la respuesta del servidor se perdió o no era la esperada);
  - «No pudimos recibir tu solicitud. Revisa los datos o escríbenos por WhatsApp.» (el servidor la rechazó);
  - «Hay un límite temporal de solicitudes…» (demasiados envíos seguidos).
  
  Si sale alguno, **no vuelvas a enviar**: manda la captura y la hora a Reynol.
- **Captura:** la tarjeta «Solicitud enviada» (o el mensaje de error) con la hora visible si se puede.

(sites/taller-wolf/v8/assets/app.js, envío del formulario y textos `sendUnconfirmed`, `sendError`, `sendLimited`; diagnóstico del error anterior en docs/workshop/PROGRESS.md, sección «TEST: el formulario de la web llegaba también a producción»)

### Bloque 4. Repetir dos veces más

La falla de antes ocurría en más o menos la mitad de los envíos. Por eso se repite.

- **Toca:** «Cotizar de nuevo». Llena otra vez los mismos datos, pero en «Servicio o falla» escribe «PRUEBA LANCE 2: revisión de frenos».
- **Espera** al menos 30 segundos desde el envío anterior. Si no, el sitio avisa «Espera … s para enviar otra cotización.» y no envía.
- **Toca:** «Enviar solicitud» y anota la hora.
- Repite una tercera vez con «PRUEBA LANCE 3: revisión de frenos».
- **Pasa si:** las tres veces aparece «Solicitud enviada».
- **Captura:** la tarjeta de la segunda y de la tercera vez.

No mandes más de tres: el mismo teléfono solo puede enviar 5 solicitudes al día y cada conexión 6 por hora (src/app/api/workshop/public/inquiries/route.ts).

### Bloque 5. La IP real del visitante (lo revisa Reynol, no Lance)

Lance: aquí no tienes que hacer nada en el sistema. Solo manda a Reynol las **tres horas** que anotaste.

Para Reynol: el portal no muestra la IP, pero **la base sí la guarda**. Cada envío aceptado por el límite deja una fila en la tabla RateLimitHit con la llave «workshop-wolf-inquiry:<organización>:<visitante>». El visitante es la IPv4 o el prefijo IPv6 /64, y «unknown» si la app no recibió una IP confiable (src/app/api/workshop/public/inquiries/route.ts; src/lib/workshop/visitor-bucket.ts; src/lib/client-ip.ts). Las filas se borran solas después (src/lib/rate-limit.ts: limpieza por llave al pasar la ventana de una hora y barrido ocasional de lo que tiene más de un día), así que la revisión se hace el mismo día de la prueba.

Con acceso de lectura al VPS de TEST, estos dos comandos solo leen. Ninguno muestra la IP ni cabeceras: el primero solo dice si cada visitante fue IP pública, privada o desconocida, y el segundo solo imprime hora y código de estado.

```
sudo docker exec reymen-test-postgres psql -U reymen_test -d reymen_test -c 'SELECT "createdAt", CASE WHEN key LIKE $$%:unknown$$ THEN $$sin IP$$ WHEN key ~ $$:(10\.|127\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|f[cd][0-9a-f]{2}:|fe80:|0:0:0:0::)$$ THEN $$privada$$ ELSE $$publica$$ END AS tipo FROM "RateLimitHit" WHERE key LIKE $$workshop-wolf-inquiry:%$$ ORDER BY "createdAt" DESC LIMIT 10'
sudo docker logs --since 2h reymen-test-wolf-site 2>&1 | grep "POST /api/workshop/public/inquiries" | awk '{print $4, $9}'
```

- **Pasa si:** el primero muestra tres filas «publica» a las horas de Lance (la columna createdAt está en UTC; Monterrey es UTC−6), y el segundo muestra 200 en el campo de estado (la segunda columna) para esas mismas horas.
- **Privadas** son solo 10.0.0.0/8, 172.16.0.0 a 172.31.255.255, 192.168.0.0/16, 127.0.0.0/8 y sus equivalentes IPv6. Una IP 172.x fuera de 172.16 a 172.31 es pública.
- **No pasa si** sale «sin IP» o «privada»: el proxy no está entregando la IP real del visitante. Que no aparezca el aviso «sin IP de cliente confiable» en el registro de la app **no basta** para darla por probada.
- Si en el estado aparece 307, la web todavía manda parte de los envíos a la app equivocada: ver docs/workshop/SOLICITUD_307_DIAGNOSTICO.md en la rama claude/wolf-solicitud-307.
- A Lance o al grupo solo se les comparte el resultado (pasa o no pasa, con hora y estado). Nunca la IP, la llave completa ni líneas completas del registro.

---

## Parte 2. La solicitud dentro del sistema

### Bloque 6. Entrar a Talleres

- **Abre:** https://apptest.reymen.mx e inicia sesión.
- **Toca:** «Talleres» en el menú lateral.
- **Debes ver:** las pestañas Panel, Cotizaciones, Órdenes, Vehículos, Contactos, Inventario, Compras, Caja, Guía de uso y Configuración. Junto a «Cotizaciones» hay un número en rojo: las solicitudes por atender.
- **Pasa si:** ves las pestañas y el número rojo es al menos 3.
- **Captura:** la fila de pestañas con el número rojo.

(src/components/portal/PortalSidebar.tsx; src/lib/i18n.ts, «Talleres»; src/components/workshop/WorkshopTabs.tsx)

### Bloque 7. Ver las solicitudes recibidas

- **Toca:** la pestaña «Cotizaciones». Arriba aparecen dos apartados: «Por atender» y «Mis cotizaciones». Quédate en «Por atender».
- **Debes ver:** una tarjeta por cada solicitud con el nombre «Cliente Prueba Lance», el teléfono +525550001218, la etiqueta «Web», la etiqueta verde «Nueva», «Vehículo: Nissan Versa 2018 · PRB1218», «Recibida: hace … min» y «Servicio solicitado: PRUEBA LANCE…». Debajo, los botones «Cotizar», «WhatsApp» y «Descartar».
- **Pasa si:** hay **exactamente tres** tarjetas de «Cliente Prueba Lance», una por envío, sin repetidas.
- **Captura:** las tres tarjetas.

(src/components/workshop/WorkshopQuoteSections.tsx; src/components/workshop/WorkshopRequests.tsx)

### Bloque 8. Abrir una solicitud

- **Toca:** el texto de la tarjeta «PRUEBA LANCE: rechinan…» (la primera). No toques los botones todavía.
- **Debes ver:** se despliega «Placas: PRB1218 · Kilometraje: 85000 km» y el enlace «Ver contacto en CRM». La etiqueta cambia de «Nueva» (verde) a «Vista» (azul).
- **Pasa si:** la etiqueta cambia a «Vista». El número rojo **no baja** por solo abrirla: baja hasta que la cotizas o la descartas.
- **Captura:** la tarjeta abierta con «Vista».

(src/components/workshop/WorkshopRequests.tsx; contador en src/app/(portal)/portal/workshop/page.tsx, `pendingWhere`)

### Bloque 9. Descartar las dos solicitudes extra

- **Toca:** «Descartar» en la tarjeta «PRUEBA LANCE 2». Aparece la pregunta «¿Descartar esta solicitud? Seguirá en el historial del contacto.» Acepta.
- Repite con «PRUEBA LANCE 3».
- **Debes ver:** el aviso «Solicitud descartada» y la tarjeta desaparece de la lista.
- **Pasa si:** queda solo la tarjeta «PRUEBA LANCE: rechinan…» y el número rojo bajó en 2.
- **Captura:** la lista con una sola tarjeta de prueba.

(src/components/workshop/WorkshopRequests.tsx, función `discard`)

---

## Parte 3. Contacto, vehículo y cotización

### Bloque 10. Crear el contacto y el vehículo desde la solicitud

- **Toca:** «Cotizar» en la tarjeta que quedó.
- **Debes ver:** la página «Nueva cotización» con el recuadro «Solicitud del sitio: Cliente Prueba Lance · +525550001218» (el sistema agrega +52 al teléfono) y abajo «Preparar cliente y vehículo», con los campos VIN (opcional), Placas (opcional), Kilometraje (opcional) y la casilla «Verifiqué la identidad del cliente y que este vehículo le pertenece».
- **Toca y escribe:** deja VIN vacío. Si Placas o Kilometraje están vacíos, escribe PRB1218 y 85000. Marca la casilla. Toca «Continuar a cotización».
- **Pasa si:** aparece el aviso «Cliente y vehículo preparados» y la página cambia al formulario «1 / 4 · Auto que llegó».
- **Captura:** el aviso o el formulario 1 / 4.

(src/app/(portal)/portal/workshop/quotes/new/page.tsx; src/components/workshop/PrepareWorkshopRequest.tsx; regla de placas y kilometraje en src/actions/workshop.ts, `createWorkshopVehicleFromRequest`)

### Bloque 11. Cotización con IVA: paso 1 de 4, el auto

- **Debes ver:** «1 / 4 · Auto que llegó» y en «Vehículo» ya elegido «Nissan Versa 2018 · PRB1218 · Cliente Prueba Lance».
- **Toca:** «Continuar».
- **Pasa si:** cambia a «2 / 4 · Servicio».
- **Captura:** no hace falta.

(src/components/workshop/CreateQuoteForm.tsx)

### Bloque 12. Paso 2 de 4, el servicio

- **Debes ver:** «Servicio» ya lleno con «PRUEBA LANCE: rechinan los frenos al frenar», y los campos «Tiempo estimado» y «Notas para el cliente (aparecen en el PDF)».
- **Escribe:** Tiempo estimado «PRUEBA – 1 día». Notas: «Cotización de prueba, no válida».
- **Toca:** «Continuar».
- **Pasa si:** cambia a «3 / 4 · Precio».
- **Captura:** no hace falta.

(src/components/workshop/CreateQuoteForm.tsx)

### Bloque 13. Paso 3 de 4, el precio con IVA

- **Debes ver:** la casilla «Incluye IVA (16%)» **marcada** y una línea con: Tipo «Servicio», concepto, cantidad 1, unidad «serv.», «Precio neto» y «Costo neto interno».
- **Escribe:** en el concepto «PRUEBA mano de obra frenos», en «Precio neto» 1000. Deja el costo vacío. Usa el tipo «Servicio» o «Mano de obra», **no** «Refacción» (una refacción exige inventario y existencias para poder iniciar el trabajo más adelante).
- **Toca:** «Guardar borrador».
- **Debes ver:** el aviso «Borrador de cotización guardado» y la pantalla «4 / 4 · Enviar por WhatsApp» con la tarjeta de la cotización: «Borrador sin folio», «Cliente Prueba Lance», «Nissan Versa 2018 · PRB1218», estado BORRADOR y «$1160.00 MXN · con IVA».
- **Pasa si:** el total es **$1160.00 con IVA** (1,000 + 16 %).
- **Captura:** la tarjeta con el total.

(src/components/workshop/CreateQuoteForm.tsx; lista en src/app/(portal)/portal/workshop/page.tsx; regla de refacciones en src/actions/workshop.ts, `advanceWorkshopOrder`)

### Bloque 14. Probar el interruptor de IVA del borrador

- **Debes ver:** en la tarjeta, la casilla «Incluye IVA (16%)».
- **Toca:** quita la marca. Espera el aviso «IVA actualizado».
- **Debes ver:** el total cambia a «$1000.00 MXN · sin IVA».
- **Toca:** vuelve a marcarla.
- **Pasa si:** el total regresa a «$1160.00 MXN · con IVA» y la línea no se duplicó.
- **Captura:** la tarjeta en «sin IVA» y otra al volver a «con IVA».

(src/components/workshop/WorkshopQuoteIvaToggle.tsx)

### Bloque 15. Emitir el folio

- **Toca:** «Emitir folio».
- **Debes ver:** el aviso «Folio emitido; ya puedes descargar el PDF». En lugar de «Borrador sin folio» aparece un folio con forma TW-2026-0000 (el número cambia). La casilla de IVA desaparece y aparece «Ver PDF».
- **Pasa si:** aparece el folio. Si sale «Completa nombre, teléfono, placas y kilometraje antes de emitir el PDF con folio», faltó un dato en el bloque 10: manda captura.
- **Captura:** la tarjeta con el folio.

(src/components/workshop/QuoteActions.tsx; src/actions/workshop.ts, `issueWorkshopQuote`)

### Bloque 16. Revisar el PDF con IVA

- **Toca:** «Ver PDF». Se abre en otra pestaña.
- **Debes ver:** el logo de Taller Wolf, la palabra COTIZACIÓN con el folio, los bloques VEHÍCULO, CLIENTE y SERVICIO, la tabla «DESGLOSE DE SERVICIOS Y REFACCIONES» con CANT., CONCEPTO, P. NETO e IMPORTE, y al final «Subtotal neto» $1,000.00, «IVA (16%)» $160.00 y «TOTAL CON IVA» $1,160.00. La nota «Cotización de prueba, no válida» aparece en el PDF.
- **Pasa si:** las cifras cuadran y **no** aparece el costo interno ni la utilidad en ningún lado.
- **Captura:** el PDF completo (es todo ficticio).

(src/app/api/workshop/quotes/[id]/pdf/route.ts; src/lib/workshop/wolf-quote-pdf.ts)

### Bloque 17. Marcar enviada y registrar la aprobación

- **Regresa** a la pestaña del sistema. **No toques «Enviar por WhatsApp».**
- **Toca:** «Marcar enviada».
- **Debes ver:** el aviso «Marcada como enviada», estado ENVIADA y «Vence en 15 días» (o los días que tenga Configuración).
- **Toca:** en la lista junto al botón elige «En persona» y toca «Registrar aprobación».
- **Pasa si:** aparece «Aprobación registrada» y el estado cambia a APROBADA, con el botón «Convertir a orden».
- **Captura:** la tarjeta en APROBADA.

(src/components/workshop/QuoteActions.tsx; src/actions/workshop.ts, `markWorkshopQuoteSent` y `approveWorkshopQuote`)

### Bloque 18. Segunda cotización, sin IVA

- **Toca:** el enlace «Volver a mis cotizaciones» y después el botón azul «Nueva cotización».
- **Paso 1 / 4:** en «Vehículo» elige «Nissan Versa 2018 · PRB1218 · Cliente Prueba Lance». «Continuar».
- **Paso 2 / 4:** Servicio «PRUEBA LANCE sin IVA». «Continuar».
- **Paso 3 / 4:** **quita** la marca de «Incluye IVA (16%)».
- **Debes ver:** el aviso amarillo «Total sin IVA. Si el cliente pidió factura, revisa esta elección antes de enviar la cotización.»
- **Escribe:** concepto «PRUEBA mano de obra», Precio neto 1000. «Guardar borrador».
- **Toca:** «Emitir folio» y luego «Ver PDF».
- **Pasa si:** la tarjeta dice «$1000.00 MXN · sin IVA» y el PDF muestra «Subtotal neto» $1,000.00 y «TOTAL SIN IVA» $1,000.00, **sin** renglón de IVA.
- **Captura:** el aviso amarillo, la tarjeta y el PDF.
- Deja esta segunda cotización así; no la conviertas.

(src/components/workshop/CreateQuoteForm.tsx; src/lib/workshop/wolf-quote-pdf.ts; decisión en docs/workshop/DECISIONS.md, «IVA opcional por cotización»)

---

## Parte 4. Orden, recepción, trabajo, cobro y entrega

Todo esto se hace con la **primera** cotización (la de $1,160.00 con IVA).

### Bloque 19. Convertir a orden

- **Toca:** «Cotizaciones» → «Mis cotizaciones» y busca la cotización APROBADA de $1160.00. Toca «Convertir a orden».
- **Debes ver:** el aviso «Orden creada» y el estado CONVERTIDA.
- **Pasa si:** el estado cambia a CONVERTIDA y no aparece el botón otra vez.
- **Captura:** la tarjeta en CONVERTIDA.

(src/components/workshop/QuoteActions.tsx; src/actions/workshop.ts, `convertWorkshopQuote`)

### Bloque 20. Encontrar la orden

- **Toca:** la pestaña «Órdenes».
- **Debes ver:** una línea con forma «WO-2026-0000 · PRB1218 · Cliente Prueba Lance», el enlace «Ver historial y revisiones recomendadas» y el recuadro «1 · Recibir vehículo – Anota la falla, revisa el vehículo y sube una foto de recepción.». También el botón «Descargar orden PDF».
- **Pasa si:** la orden aparece con el paso 1.
- **Captura:** la orden.

(src/app/(portal)/portal/workshop/page.tsx; src/components/workshop/OrderOperations.tsx)

### Bloque 21. Recepción: datos del vehículo

- **Escribe:** Kilometraje de ingreso 85000; Nivel de combustible «1/2»; «¿Qué falla reporta el cliente?»: «PRUEBA rechinan frenos». Deja vacío «¿Qué encontraste al revisar?».
- **Toca:** «Checklist del vehículo: daños, testigos y pertenencias» y escribe «PRUEBA ninguno» en Daños previos, Testigos encendidos y Pertenencias.
- **Toca:** «Guardar datos del vehículo».
- **Pasa si:** aparece «Recepción guardada».
- **Captura:** el formulario lleno con el aviso.

(src/components/workshop/OrderOperations.tsx, `saveReception`)

### Bloque 22. Recepción: foto

- **Toca:** «Subir foto · recepción» y elige o toma una foto neutra (JPG, PNG o WebP, máximo 5 MB).
- **Debes ver:** el aviso «Foto guardada» y la línea «Fotos de la orden (1)». Al abrirla aparece «Antes · 1».
- **Pasa si:** la foto queda guardada.
- **Captura:** «Fotos de la orden (1)».

(src/components/workshop/OrderOperations.tsx, `upload`; src/app/(portal)/portal/workshop/page.tsx)

### Bloque 23. Pasar a diagnóstico

- **Toca:** «Pasar a diagnóstico».
- **Debes ver:** el aviso «Orden en diagnóstico» y el recuadro «2 · Diagnosticar».
- **Pasa si:** cambia al paso 2. Si sale «Completa recepción, checklist y fotos antes del diagnóstico», falta algo de los bloques 21 o 22.
- **Captura:** el paso 2.

(src/actions/workshop.ts, `advanceWorkshopOrder`)

### Bloque 24. Escribir el diagnóstico e iniciar el trabajo

- **Escribe:** en «¿Qué encontraste al revisar?» «PRUEBA balatas gastadas». Toca «Guardar datos del vehículo».
- **Toca:** «Iniciar reparación».
- **Pasa si:** aparece «Trabajo iniciado» y el recuadro «3 · Reparar».
- **Captura:** el paso 3.

(src/components/workshop/OrderOperations.tsx; src/actions/workshop.ts, `advanceWorkshopOrder`)

### Bloque 25. Foto del trabajo y lista para entregar

- **Toca:** «Subir foto · proceso» y sube otra foto neutra.
- **Toca:** «Lista para entregar».
- **Pasa si:** aparece «Lista para entregar» y el recuadro «4 · Entregar».
- **Captura:** el paso 4.

(src/components/workshop/OrderOperations.tsx)

### Bloque 26. Cobrar

- **Debes ver:** «Saldo pendiente: $1160.00 MXN», una casilla para el monto, una lista con Efectivo / Transferencia / Tarjeta y el botón «Registrar pago».
- **Escribe:** 1160 en la casilla del monto, deja «Efectivo».
- **Toca:** «Registrar pago».
- **Pasa si:** aparece «Pago registrado» y el saldo queda en $0.00 MXN.
- **Captura:** el saldo en cero.
- Opcional: en la pestaña «Caja» debe aparecer el movimiento de +$1160.00 MXN. El dinero es ficticio.

(src/components/workshop/OrderOperations.tsx; src/app/(portal)/portal/workshop/page.tsx, «Movimientos de caja»)

### Bloque 27. Entregar

- **Toca:** «Subir foto · entrega» y sube una foto neutra.
- **Escribe:** en la casilla de kilometraje de entrega, 85010. Marca «Refacciones usadas entregadas» si quieres.
- **Toca:** «Marcar entregada».
- **Pasa si:** aparece «Orden entregada» y el recuadro dice «Entregada – Esta orden ya está cerrada.».
- Si sale «Cobra el saldo o registra crédito explícito antes de entregar», el bloque 26 no quedó; si sale «Sube al menos una foto de entrega», falta la foto.
- **Captura:** la orden entregada.

(src/components/workshop/OrderOperations.tsx; src/actions/workshop.ts, `deliverWorkshopOrder`)

### Bloque 28. Historial del vehículo

- **Toca:** «Ver historial y revisiones recomendadas» en la orden.
- **Debes ver:** la ficha del Nissan Versa PRB1218 con la orden entregada en su historial.
- **Pasa si:** la orden aparece en el historial.
- **Captura:** la ficha.

(src/app/(portal)/portal/workshop/vehicles/[id]/page.tsx)

---

## Qué mandar a Reynol al terminar

1. Las capturas de cada bloque, numeradas con el número de bloque.
2. Las tres horas de envío del bloque 3 y 4.
3. Una lista corta: bloques que **pasaron**, bloques que **no pasaron** (con el texto exacto del error) y cualquier cosa rara aunque haya pasado.

## Preguntas abiertas para Reynol

- ¿Las cotizaciones y la orden de prueba se dejan en TEST o se cancelan después? El guion no las borra.
- El aviso de privacidad del sitio todavía es borrador (docs/workshop/PROGRESS.md). Esta prueba no lo valida.
- La IP no se ve en el portal; el bloque 5 depende de que alguien con acceso de lectura al VPS consulte la base de TEST y el registro del sitio el mismo día.
