# Orca — prioridades de Taller Wolf para llegar a producto casi final

> Mensaje de Lance para Orca. Actualizado: 19-dic-2026.
> Contexto y forma de trabajar: `docs/ORCA_ARRANQUE_WOLF.md` (en `claude/reventa-fase1`) y `docs/workshop/`. Las reglas de siempre aplican: costo cero, sin secretos, producción no se toca sin aprobación de Reynol, TEST no manda nada hacia afuera y no se inventan datos.

---

## 0. Prioridades (en este orden)

1. **Chat con IA en la web y en WhatsApp**, con citas que **autoriza el dueño**.
2. **Facturación CFDI 4.0** (Facturapi).
3. **Mensualidad de Wolf** dada de alta y cobrando.
4. **CRM a prueba de errores («foolproof»):** que una persona sin experiencia no pueda equivocarse ni atorarse.
5. **Pulir todo lo que tenga errores** en el flujo del taller.

Con 1–4 funcionando tenemos producto casi final.

**Estado de TEST:** está en `d7d9438` y aislado (verificado el 18-dic). La rama es `codex/workshop-wolf-site-crm`.

**Ojo:** Reynol también sube cambios de **Reventa** a esa misma rama. No toques archivos de Reventa (`src/**/resale*`, `e2e/resale.spec.ts`, `docs/reventa`). Si el CI falla por una prueba de Reventa, avísame; no la arregles tú.

---

## 1. Chat con IA (web y WhatsApp) — lo que YA existe

Léelo antes de diseñar nada. **No se construye un chat nuevo**: se usa y se completa el módulo «Agente IA».

| Pieza | Dónde | Estado |
|---|---|---|
| Inbox unificado (WhatsApp, Instagram, Messenger, chat web, correo, consultas) | `/portal/inbox`, `src/actions/inbox.ts`, `docs/crm/INBOX-CANALES.md` | Existe |
| Borrador de respuesta con IA (modo **Sugerir**: una persona envía) | `src/lib/ai-draft*`, `docs/crm/INBOX-IA.md` | Existe; requiere `ANTHROPIC_API_KEY` |
| **Chat del sitio con respuesta automática** (canal `webchat`, pasa a una persona si duda) | `src/app/api/public/chat/route.ts`, `src/lib/ai-auto-reply*` | Existe el servidor; **falta el botón/ventana del chat en `tallerwolf.com`** |
| Modos por canal: Apagado / Sugerir / Automático | `src/lib/agent-mode*`, «Agente IA → Qué hace en cada canal» | Existe |
| WhatsApp por n8n y Twilio | `n8n/workflows/reymen-inbox-whatsapp-twilio.json`, `src/lib/channel-connections/` | Flujo existe; **falta el número y las credenciales** (Reynol) |
| Conexiones de canal v1 (opt-in, flag apagado) | `docs/crm/CANAL-CONEXIONES-V1.md` | Existe, sin piloto |
| Citas públicas cada 30 min | módulo Citas, `docs/workshop/APPOINTMENTS.md` | Existe |
| Diseño de citas con autorización del dueño | `docs/workshop/CHAT_IA_CITAS_DISENO.md` | Diseño hecho por Orca, **sin construir** |
| Centro de agentes de IA (roadmap grande) | `docs/ai-agents/` | Solo diseño. **No es el camino para esto**; no lo inicies |

**Modelo de IA:** en producción, Sonnet por API, pagado por la empresa, con la clave en el `.env` del servidor. En TEST no hay clave: `AI_DRAFT_PROVIDER=mock` y `ANTHROPIC_API_KEY` vacía. Todo se construye y se prueba **con el modo simulado** y con pruebas automáticas. No se pide ni se usa ninguna clave.

### Tareas (Claude construye, Codex revisa)
- **C1. Chat en tallerwolf.com.** Agrega a `sites/taller-wolf/v8` el botón y la ventana del chat que habla con `/api/public/chat`. Debe:
  - funcionar en el celular;
  - ser bilingüe;
  - mostrar un aviso de privacidad breve;
  - si la IA no sabe o el cliente pide a una persona, ofrecer dejar su WhatsApp, que llega al CRM.
  - La web v8 trae un chatbot heredado del ZIP: reemplázalo o reutilízalo, no dejes dos.
  - Pruebas: e2e del sitio con la respuesta simulada.
- **C2. Citas desde el chat, con autorización del dueño** (según `CHAT_IA_CITAS_DISENO.md`):
  - El cliente pide cita → la IA revisa la disponibilidad **real** del módulo Citas → crea la cita como **pendiente de autorización** (no confirmada).
  - Se le avisa al dueño. En TEST, el aviso queda en el Inbox / panel y en la cola de salida hacia n8n, que **no envía**.
  - Botones **Autorizar / Proponer otra hora / Rechazar** en la app. Más adelante, también por WhatsApp.
  - Solo al autorizar se le confirma al cliente.
  - Si el dueño no contesta en X horas, el cliente recibe «tu solicitud está en revisión». X queda configurable, con valor provisional de 2 h, hasta que Reynol lo defina.
  - Todo con auditoría y aislamiento por organización.
  - Pruebas: autorizar, rechazar, proponer otra hora, horario ocupado, fuera de horario, cliente duplicado, otra organización.
- **C3. Riesgo de recordatorios (arreglar primero, es corto).** `src/app/api/v1/appointments/due-reminders/route.ts` incluye citas de `wolf_web` / `wolf_smartcard` y contactos con `doNotContact`. Exclúyelos hasta que exista la autorización del dueño. Lleva su prueba de integración.
- **C4. WhatsApp.** Deja todo listo para conectar el número cuando Reynol lo dé: el flujo n8n, el canal en «Agente IA» con modo Sugerir por defecto y una guía paso a paso para Lance en `docs/workshop/WHATSAPP_CONEXION.md`. Incluye qué cuenta crear, qué datos pegar **en n8n** (nunca en el chat) y cómo probar con el sandbox de Twilio, que es gratis. **No** contrates ni compres un número.

---

## 2. Facturación CFDI 4.0 (Codex construye, Claude revisa)

Reynol confirmó: **Facturapi** u otro proveedor; el adaptador `FiscalProvider` permite cambiarlo. Plan ya hecho: `docs/workshop/FACTURACION_INTEGRACION_PLAN.md`.

- **F1. Integrar** `codex/workshop-fiscal-sandbox` en una rama nueva desde `codex/workshop-wolf-site-crm`:
  - resolver los conflictos de `prisma/schema.prisma` y `src/proxy.ts`;
  - **renombrar o reordenar la migración** `20261218090000_workshop_fiscal_sandbox` para que quede después de las de Reventa (hasta `20261228…`), sin romper las bases que ya la aplicaron (revisa con `prisma migrate status`);
  - CI en verde.
- **F2. Probar el flujo completo con el proveedor simulado** (pruebas automáticas): preparar → vista previa → timbrar (simulado) → PDF/XML → cancelar con motivo.
- **F3. Completar lo que falta según la auditoría fiscal:**
  - pagos en parcialidades o diferidos (PPD) y complemento de pago;
  - anticipos;
  - métodos de pago con tarjeta de crédito (04) y de débito (28);
  - nota de crédito;
  - factura global al público en general.
  - Donde una clave SAT no sea segura, deja la propuesta **editable** y márcala «revisar con contador». No las inventes como definitivas.
- **F4. Timbrado de prueba real con Facturapi (sandbox):** necesita una clave **de prueba** (`sk_test_`) que Reynol o Lance crean en Facturapi, que es gratis en modo prueba. Esa clave se guarda en el `.env.test` **del servidor**, con entrada oculta, nunca en el chat. Prepara la guía paso a paso; **no la pidas en el chat**.
- **F5. Para producción:** cuenta live, CSD del taller y revisión del contador. Solo con aprobación de Reynol.

---

## 3. Mensualidad de Wolf (Claude, paso a paso con Lance)

Reynol confirmó: **producción ya genera mensualidades** y Lance tiene **luz verde para configurar los precios también en producción**.

- **M1. Revisión (solo lectura):** cómo están hoy los planes y precios en producción y qué falta para Starter, Professional y Business. Lance corre consultas de solo lectura y manda capturas.
- **M2. Guía para crear los precios live en Stripe**, en **modo real**, separado del de prueba, sin mezclar claves. Luego ligarlos en `app.reymen.mx` → Admin → Planes. Un paso a la vez, como se hizo en TEST con Muse (pasos 5–11 en `docs/PROMPT_ORCA.md`, sección Stripe). **Antes de cada paso en producción, pide la confirmación de Lance.**
- **M3. Wolf:** definir con Reynol qué paga (plan base o «A la medida», implementación y módulos). Hasta tener esa respuesta, **no se le contrata nada a Wolf**.
- **M4.** Lo de subir la INE a Stripe: si producción ya cobra, la cuenta probablemente ya está verificada. Confírmalo con Lance en el panel de Stripe (Configuración → Cuenta), sin capturas de datos personales.

---

## 4. CRM a prueba de errores (Codex audita, Claude corrige)

Objetivo: **que el personal del taller, sin experiencia, no pueda equivocarse ni atorarse.**

- **U1. Auditoría de UX** del módulo Talleres a 390 px (celular) y en escritorio, con capturas. Recorre:
  - Solicitudes → Cotizar → Cotización → PDF → Convertir a orden;
  - Recepción con fotos → Trabajo → Cobro → Entrega;
  - Caja, Compras, Inventario, Contactos, Citas, Panel.

  En cada pantalla busca:
  - botones que no dicen qué pasa;
  - acciones peligrosas sin confirmación (borrar, cancelar, cobrar, entregar);
  - formularios que dejan guardar datos inválidos o vacíos;
  - errores sin explicación o en inglés;
  - pasos sin «Atrás» o sin «Cancelar»;
  - textos técnicos (SKU, ID, estado interno);
  - pantallas que no se actualizan después de guardar;
  - doble toque que duplica;
  - campos que se pierden al recargar;
  - botones tapados en el celular.

  Guárdalo en `docs/workshop/UX_FOOLPROOF_AUDITORIA.md`, con prioridad P0, P1 o P2.
- **U2. Corregir P0 y P1**, cada corrección con su prueba (vitest o e2e en el celular). Reglas que ya funcionan en Reventa y conviene copiar:
  - refrescar la pantalla **antes** del aviso de éxito;
  - normalizar el texto al guardar, sin recortar al teclear;
  - confirmar y permitir deshacer las acciones de dinero;
  - mensajes en español sencillo con su traducción al inglés;
  - nada técnico a la vista.

---

## 5. Pulir lo que tenga errores

- **P1. Correr el guion de prueba** `docs/workshop/GUION_PRUEBA_TEST.md` con Lance, un paso a la vez. Cada falla se vuelve una tarea con causa, corrección y prueba.
- **P2.** Si el CI de la rama falla por algo que **no** es Reventa, se arregla. Si es de Reventa, se le avisa a Lance.

---

## 6. Qué depende de Reynol (pregúntaselo a Lance todo junto, una vez)

1. Número y proveedor de WhatsApp (Twilio o WhatsApp Cloud API).
2. Teléfono del dueño para los avisos y cuánto esperar su respuesta.
3. ¿TEST lleva una clave de IA con límite de gasto para probar el agente real, o seguimos solo en modo simulado?
4. Qué paga Wolf: plan, precio, implementación y módulos.
5. Datos fiscales de Wolf y su contador; quién crea la cuenta de prueba de Facturapi.
6. ¿Arreglamos ya el riesgo de recordatorios (C3)? Recomendado: sí.
7. Si el mecánico puede hacer borradores de cotización sin precio.

Mientras no respondan, **todo lo demás se construye y se prueba en modo simulado**; no hay que esperar.

---

## 7. Reparto y orden sugerido

| Orden | Tarea | Principal | Revisor |
|---|---|---|---|
| 1 | C3 riesgo de recordatorios | Claude | Codex |
| 2 | U1 auditoría foolproof | Codex | Claude |
| 3 | F1 integrar facturación | Codex | Claude |
| 4 | C1 chat en tallerwolf.com | Claude | Codex |
| 5 | C2 citas con autorización del dueño | Claude | Codex |
| 6 | F2–F3 completar facturación | Codex | Claude |
| 7 | U2 correcciones foolproof | Claude | Codex |
| 8 | M1–M2 mensualidades en producción (con Lance) | Claude | Orca |
| 9 | C4 guía de WhatsApp | Claude | Codex |

**Cómo se entrega:**
1. Una rama por tarea, desde `codex/workshop-wolf-site-crm`, con su código y sus pruebas.
2. Push de la rama. Sin PostgreSQL local, las pruebas de base de datos se marcan **NO PROBADO (local)**.
3. Lance me pasa los nombres de las ramas a mí (Claude en la nube). Yo corro todas las pruebas, junto con merge a la rama de TEST, espero el CI 6/6 y le doy a Lance el comando para actualizar TEST.

En cuanto Lance tenga PostgreSQL en su computadora, Orca puede hacer ese último paso él mismo.

**Tu primera respuesta:** confirma el orden. Lanza primero **C3** y **U1** en paralelo. Avísale a Lance antes de lanzar a los agentes.
