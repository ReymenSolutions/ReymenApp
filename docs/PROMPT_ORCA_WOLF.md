# Prompt para Orca — Pendientes de Taller Wolf (Reymen Talleres)

> Pega este documento a Orca **después** de `docs/PROMPT_ORCA.md`. Ese primer prompt explica la plataforma, las personas, las reglas, el ambiente, la regla de costo cero y cómo repartir el trabajo entre Claude y Codex. Todo eso aplica aquí igual.
> Actualizado: 16-dic-2026.

---

## 0. Antes de empezar

- **Regla de costo cero:** solo se usa lo que ya está incluido en las sesiones de Claude y de Codex de Lance. Si a un agente se le acaba el uso, se descarta. Nunca se pagan créditos, API keys ni servicios.
- **Las pruebas en TEST las hacen Lance y Reynol.** No hay pruebas con mecánicos ni con personal del taller. Tú preparas los pasos de prueba, con el resultado esperado de cada uno; ellos los corren y te mandan capturas.
- **Producción no se toca** sin un PR aprobado por Reynol. No se piden secretos y TEST no manda nada hacia afuera.
- **Servicios externos que cobran** (WhatsApp Business o Twilio, PAC de facturación, modelos de IA, correo): solo se usan en modo de prueba o sandbox gratuito. Si un paso pide contratar o pagar, te detienes y se lo preguntas a Reynol.
- **Tu primera respuesta no cambia código.** Lee los documentos de la sección 1, confirma qué partes ya existen en el código y entrega un plan con este orden: qué hace Claude, qué hace Codex y qué deciden Lance y Reynol.

## 1. Lee primero

Rama de Taller Wolf: **`codex/workshop-wolf-site-crm`** (también es la rama que despliega TEST).

- `CLAUDE.md` de la raíz.
- `docs/workshop/reymen-talleres-spec.md` (la especificación), `FASE0_AUDITORIA.md`, `DECISIONS.md`, `PROGRESS.md`, `TASKS.md`.
- `docs/workshop/APPOINTMENTS.md` y `docs/appointments/AUDIT_2026-12-04.md` (citas).
- `docs/production/WOLF_RELEASE_2026-12-04.md`, `docs/PLANES.md`, `docs/COBRO.md` y `docs/production/SERVICIOS_COMERCIALES_IMPLEMENTACION_2026-11-05.md`.
- `docs/ai-agents/` (agentes de IA), `src/actions/whatsapp-assistant.ts`, `n8n/workflows/reymen-inbox-whatsapp-twilio.json`.
- Facturación: **rama `codex/workshop-fiscal-sandbox`**, en `docs/workshop/FACTURACION_2A.md` y `FACTURACION_2A_AUDITORIA.md`.

El módulo es bilingüe (español e inglés). Ningún criterio se marca listo sin probarlo.

## 2. Lo que ya existe (no se rehace)

- **Módulo Talleres** con este flujo:
  - vehículos, cotizaciones con IVA o sin IVA y su PDF;
  - órdenes, recepción con fotos y trabajo;
  - inventario, compras, caja, pagos, crédito, devoluciones y cancelación;
  - panel e historial por vehículo.
- **Web v8 de Taller Wolf** con formulario que llega al CRM y a «Solicitudes».
- **Citas públicas** cada 30 min, que usan el módulo Citas. El pase a producción ya está preparado (PR #214 y `deploy/activate-wolf-booking-production.sh`).
- **SmartCard** de Wolf.
- **Facturación CFDI 4.0, Fase 2A**, en la rama `codex/workshop-fiscal-sandbox`:
  - sandbox con Facturapi, apagado por defecto;
  - certificados de sello cifrados y snapshots;
  - **no se ha timbrado nada real**.
- **Stripe en TEST** funcionando: Checkout, webhook y portal (ver `docs/PROMPT_ORCA.md`).
- **Base para WhatsApp e IA:** asistente de WhatsApp, flujos de n8n con Twilio y centro de agentes de IA. Hay que revisar cuánto sirve para Wolf.

## 3. Pendientes para entregar Taller Wolf

### A. Validación en TEST (la hacen Lance y Reynol)
1. Recorrido completo en TEST: solicitud web → cotización → orden → recepción con fotos → trabajo → cobro → entrega. Tú escribes el guion con «pasa si…».
2. Repetir en TEST la solicitud real desde la web. Antes falló con un error genérico; confirmar la causa del POST 307.
3. Que Reynol y Lance revisen el PDF de cotización con datos reales del taller.
4. En el servidor, confirmar que se ve la IP real de quien visita la web.
5. Decidir si el mecánico puede crear borradores de cotización sin precios.

### B. Sitio tallerwolf.com
6. Recibir el logotipo limpio definitivo y los recursos de la animación de la portada.
7. Validar la web v8 y su formulario en navegador; luego DNS y TLS del dominio real antes de publicar.

### C. Correo y aviso legal
8. Correo corporativo `@tallerwolf.com`: buzón `ricardo@tallerwolf.com` y registros MX, SPF, DKIM y DMARC. Guía en `docs/workshop/CORREO-TALLERWOLF.md`, si existe.
9. Aviso de privacidad:
   - completar los datos legales y la identidad del taller;
   - definir la retención: 90 días para solicitudes y 12 meses para fotos;
   - implementar el borrado o anonimizado automático. Hoy no existe. Debe ser un endpoint que llame n8n o un script de mantenimiento, porque no hay cron.

### D. Chat automático con IA (web y WhatsApp) — NUEVO
10. **Chat con IA en la web de Wolf:**
    - responde dudas con datos reales del taller: servicios, horarios, ubicación;
    - nunca inventa precios ni promete diagnósticos;
    - capta nombre, teléfono, vehículo y servicio, y crea el Lead o la Solicitud en el CRM.
    - La web v8 ya trae un chatbot heredado: revisar si es reutilizable.
11. **Chat con IA en WhatsApp:**
    - mismo comportamiento que en la web, sobre el número de WhatsApp del taller;
    - va por n8n, con Twilio o la API oficial de WhatsApp Cloud.
    - Antes de construirlo, Reynol decide qué número y qué proveedor se usan. En TEST, solo sandbox: nada sale hacia clientes reales.
12. **Citas desde el chat con aviso al dueño:**
    - Cuando alguien pide cita («quiero cita mañana a las 5 pm»), la IA revisa la disponibilidad real del módulo Citas y crea la cita como **pendiente**.
    - Al mismo tiempo, el dueño recibe por WhatsApp un aviso con el resumen («Juan quiere cita mañana 17:00, Versa 2018, afinación») y botones o respuesta **Autorizar / Proponer otra hora / Rechazar**.
    - Solo cuando el dueño autoriza, el cliente recibe la confirmación.
    - Todo queda en auditoría.
    - Si el dueño no contesta en X tiempo (Reynol define cuánto), al cliente se le dice que su solicitud está en revisión.
13. **Reglas de la IA:**
    - el modelo solo se usa con el uso incluido o en un modo gratuito de prueba; si no hay, se queda apagado y se avisa;
    - si la IA no tiene un dato, responde que alguien del taller le contesta;
    - pasa la conversación a una persona cuando el cliente lo pide;
    - respeta el consentimiento y la baja («BAJA»);
    - no comparte costos internos ni datos de otros clientes;
    - aislamiento por organización;
    - pruebas automáticas de: aviso al dueño, autorizar y rechazar, horario ocupado, fuera de horario y cliente duplicado.

### E. Facturación electrónica legal mexicana (CFDI 4.0) — NUEVO
14. Integrar `codex/workshop-fiscal-sandbox` con la rama de Wolf: merge, conflictos, migración y CI en verde.
15. Probar el timbrado en sandbox del proveedor (PAC Facturapi) con datos de prueba: emisión, descarga de PDF y XML, envío al cliente (solo a direcciones de prueba en TEST) y cancelación con motivo.
16. Completar lo que la auditoría marca como faltante:
    - pagos en parcialidades o diferidos (PPD) y complemento de pago;
    - anticipos;
    - métodos de pago con tarjeta de crédito (04) y de débito (28);
    - nota de crédito;
    - factura global al público en general.
    - Validar las claves SAT con el contador de Wolf, sin inventarlas.
17. Para producción, Reynol decide y contrata:
    - cuenta live del PAC;
    - CSD real del taller;
    - régimen fiscal y RFC confirmados por su contador.
    - Nada live se activa sin su aprobación.

### F. Mensualidad de Wolf dada de alta correctamente — NUEVO
18. Definir con Reynol qué paga Wolf: plan base (Starter, Professional o Business) o acuerdo «A la medida»; cuota de implementación; módulos incluidos (Talleres, Citas, SmartCard, facturación, chat IA y WhatsApp).
19. Dar de alta esos servicios en el catálogo de Planes y Servicios comerciales: precio pactado por organización (`StripeContractPrice`) y cargo único de implementación (ver `docs/COBRO.md` y `docs/PLANES.md`).
20. Probar en TEST con una organización ficticia que el cobro, la renovación, los módulos habilitados y el bloqueo por falta de pago cuadren. **No contratarle nada a Wolf en TEST.**
21. En producción, activar la suscripción real de Wolf solo con Stripe live configurado aparte, sin mezclarlo con TEST, y con aprobación de Reynol.

### G. Paso a producción
22. Revisión de seguridad independiente (Codex) y aceptación de punta a punta (Lance y Reynol en TEST).
23. Respaldo de la base de producción; aplicar las migraciones de Workshop y de facturación (nunca se han aplicado a una base real); PR a `main` aprobado por Reynol.
24. Activar el módulo de talleres solo para Wolf y cargar su catálogo y precios reales, dados por Reynol, no inventados.

### H. Después de la entrega (no bloquea)
- Utilidad real por orden (conciliar el costo de las refacciones).
- Recordatorios de mantenimiento por WhatsApp, con consentimiento.

## 4. Reparto sugerido

| Trabajo | Principal | Revisor |
|---|---|---|
| Guiones de prueba para Lance y Reynol (A) y pasos de servidor (B, C) | Claude | Orca |
| Aviso de privacidad y borrado automático (C9) | Claude | Codex |
| Chat IA web y WhatsApp, y citas con autorización (D) | Claude (lógica, CRM y citas) + Codex (flujos n8n y pruebas) | el otro |
| Integrar y completar facturación (E) | **Codex** (creó la rama fiscal) | Claude |
| Mensualidad y servicios (F) | Claude | Codex |
| Seguridad y plan de producción (G) | Codex | Claude |

Regla: **un agente por rama**, ramas que salen de `codex/workshop-wolf-site-crm`. Nunca dos agentes en los mismos archivos. Orca hace los merges, Codex revisa cada diff y CI debe quedar 6/6 en verde antes de dar el comando de TEST.

## 5. Decisiones que necesitas de Reynol (pregúntalas al inicio, juntas)

1. Número de WhatsApp del taller y proveedor (Twilio o WhatsApp Cloud API).
2. Teléfono del dueño para los avisos, y cuánto esperar su respuesta.
3. Modelo de IA a usar, sin costo, y si el chat se activa ya o después.
4. Qué paga Wolf: plan, precio pactado, implementación y módulos.
5. Datos fiscales de Wolf y su contador; cuándo contratar el PAC live.
6. Datos legales para el aviso de privacidad y los plazos de retención.
7. ¿El mecánico puede crear borradores de cotización sin precios?
8. Logotipo y recursos definitivos.

## 6. Formato de reporte

En español, con una tabla `# | Pendiente | Estado | Evidencia` y los estados PASA / PASA (revisión) / NO PROBADO / FALTA. Indica qué agente hizo qué, los commits y el CI. Para Lance: un paso a la vez y comandos de una sola línea.
