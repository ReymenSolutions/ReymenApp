# Orca — plan de hoy: trabajar en local y pasarle el resultado a Claude en la nube

> Mensaje para Orca. Hoy no tenemos la contraseña de Ubuntu (es de Reynol y la tendremos mañana). Sin ella no se pueden instalar PostgreSQL ni paquetes con `sudo`. Aun así vamos a avanzar.
> Actualizado: 18-dic-2026. Contexto completo en `docs/ORCA_ARRANQUE_WOLF.md`.

---

## 1. Cómo nos repartimos hoy

- **Tú (Orca), en la computadora de Lance:** orquestas a **Claude y Codex** para desarrollar en `~/ReymenApp`. Cada agente trabaja en su propia rama y hace commits locales.
- **Claude en la nube (claude.ai/code):** recibe tu trabajo. Allá ya hay PostgreSQL, Playwright y acceso a GitHub. Corre todas las pruebas, corrige lo que falle, sube y hace merge a la rama de TEST cuando el CI esté en verde. Después le da a Lance el comando para actualizar apptest.
- **Mañana**, con la contraseña, instalamos PostgreSQL, `gh` y Playwright aquí, y ya no hace falta este puente.

**Lo que puedes correr hoy:** `npx tsc --noEmit -p .`, `npx eslint <archivos>` y las pruebas de vitest que **no** usan base de datos.
**Lo que no puedes correr hoy:** las pruebas que necesitan PostgreSQL (dicen `Can't reach database server at localhost:5432`) y los e2e de Playwright. **Márcalas NO PROBADO (local)**; Claude en la nube las corre.

---

## 2. Tareas de hoy (no necesitan decisiones de Reynol)

| # | Tarea | Agente | Rama local | ¿Cambia código? |
|---|---|---|---|---|
| 1 | **Guion de prueba de apptest** para Lance: solicitud web → cotización → orden → recepción con fotos → cobro → entrega. Incluye repetir una solicitud real desde la web. Cada paso con «pasa si…» y qué captura mandar. Guárdalo en `docs/workshop/GUION_PRUEBA_TEST.md` | Claude | `claude/wolf-guion-prueba` | No (solo docs) |
| 2 | **Error de la solicitud web (POST 307 y luego 200, con aviso de error genérico).** Busca la causa en el código (formulario de `sites/taller-wolf/v8`, la ruta pública de solicitudes y el proxy o `src/proxy.ts`). Si la causa es clara y local, corrígela **con su prueba**; si depende del servidor (Nginx), explícalo y deja el comando de diagnóstico de solo lectura para Lance | Claude | `claude/wolf-solicitud-307` | Tal vez |
| 3 | **Facturación:** compara `origin/codex/workshop-fiscal-sandbox` con `origin/codex/workshop-wolf-site-crm`. Haz una lista de conflictos y de qué migraciones chocan, y propón un plan de integración. **No hagas merge.** Guárdalo en `docs/workshop/FACTURACION_INTEGRACION_PLAN.md` | Codex | `codex/wolf-fiscal-plan` | No (solo docs) |
| 4 | **Diseño del chat con IA y de las citas autorizadas por el dueño** (web y WhatsApp): qué piezas ya existen (`src/actions/whatsapp-assistant.ts`, `n8n/workflows/`, módulo de citas, `docs/ai-agents/`), cómo sería el flujo «cliente pide cita → aviso al dueño → Autorizar / Proponer otra hora / Rechazar → confirmación», qué datos faltan y las preguntas para Reynol. **Solo el diseño, sin construir.** Guárdalo en `docs/workshop/CHAT_IA_CITAS_DISENO.md` | Codex | `codex/wolf-chat-diseno` | No (solo docs) |
| 5 | Revisión cruzada: Codex revisa el diff de la tarea 2 y Claude revisa los documentos 3 y 4 | ambos | — | — |

Antes de empezar, lee en `~/ReymenApp` (rama `codex/workshop-wolf-site-crm`): `CLAUDE.md`, `AGENTS.md` y `docs/workshop/` (spec, `DECISIONS.md`, `PROGRESS.md`, `TASKS.md`, `APPOINTMENTS.md`), además de `docs/PROMPT_ORCA_WOLF.md` y `docs/ORCA_ARRANQUE_WOLF.md`.

Reglas de siempre:
- Costo cero: solo las suscripciones de Claude y Codex.
- Nada de secretos en el chat ni en Git.
- No tocar producción, Loyalty ni el servidor.
- No inventar datos.
- Commits en español, sin nombres de modelos de IA.
- Texto nuevo de la app en español e inglés.
- Es Next.js 16: lee `node_modules/next/dist/docs/` antes de tocar código de Next.

---

## 3. Cómo se trabaja cada rama

```bash
cd ~/ReymenApp
git fetch origin && git checkout -b <rama> origin/codex/workshop-wolf-site-crm
# … cambios …
git add -A && git commit -m "Wolf: <qué se hizo>"
```
- Una rama por tarea; nunca dos agentes en los mismos archivos.
- **No hagas merge a `codex/workshop-wolf-site-crm`.** Eso lo hace Claude en la nube después de probar.
- Al final de cada tarea agrega una línea en `docs/workshop/PROGRESS.md` dentro de esa misma rama: qué se hizo, qué pruebas corrieron y cuáles quedaron NO PROBADO (local).

---

## 4. Cómo le pasamos el trabajo a Claude en la nube

### Opción A (la preferida): instalar `gh` sin contraseña y subir las ramas
`gh` es un solo programa. Se puede poner en la carpeta del usuario, sin `sudo`. Guía a Lance **un comando a la vez**:
```bash
mkdir -p ~/.local/bin && cd /tmp
curl -fsSL -o gh.tar.gz https://github.com/cli/cli/releases/download/v2.63.2/gh_2.63.2_linux_amd64.tar.gz
tar -xzf gh.tar.gz && cp gh_2.63.2_linux_amd64/bin/gh ~/.local/bin/ && cd ~/ReymenApp
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc && source ~/.bashrc && gh --version
gh auth login          # GitHub.com → HTTPS → Login with a web browser (Lance pega el código en el navegador; no pega tokens)
gh auth setup-git
```
Después, sube cada rama, **solo las ramas de trabajo**:
```bash
git push -u origin claude/wolf-guion-prueba claude/wolf-solicitud-307 codex/wolf-fiscal-plan codex/wolf-chat-diseno
```
Y dale a Lance los nombres de las ramas para que se los pase a Claude en la nube.

Si `gh auth login` pide algo distinto o falla, **no insistas**: pasa a la opción B.

### Opción B (respaldo): un paquete de git (bundle)
Un bundle guarda los commits y su historial completo. Es mejor que un zip de carpetas.
```bash
cd ~/ReymenApp
git bundle create ~/wolf-hoy.bundle origin/codex/workshop-wolf-site-crm..claude/wolf-guion-prueba origin/codex/workshop-wolf-site-crm..claude/wolf-solicitud-307 origin/codex/workshop-wolf-site-crm..codex/wolf-fiscal-plan origin/codex/workshop-wolf-site-crm..codex/wolf-chat-diseno
git bundle verify ~/wolf-hoy.bundle
cp ~/wolf-hoy.bundle /mnt/c/Users/reyno/Desktop/
```
(Incluye en el comando solo las ramas que de verdad existan.) Lance sube `wolf-hoy.bundle` desde su Escritorio al chat de Claude en la nube.

**Nunca** metas en el paquete `node_modules`, `.env`, llaves, capturas con datos de clientes ni la carpeta `.git` completa de otro lado.

---

## 5. Qué le entregas a Lance al terminar

Un mensaje para pegarle a Claude en la nube, con este formato:
```
Trabajo de Orca del 18-dic (Taller Wolf), base: codex/workshop-wolf-site-crm @ <commit>
Entrega por: [opción A, ramas subidas] / [opción B, wolf-hoy.bundle]
| Rama | Tarea | Commits | Pruebas locales que pasaron | NO PROBADO (local) | Notas |
|---|---|---|---|---|---|
Pendiente de decisión de Reynol: …
```
Claude en la nube corre lo que faltó (pruebas con base de datos, e2e y suite completa), corrige y sube. Con el CI 6/6 en verde, le da a Lance el comando para actualizar TEST y los pasos para comprobarlo.

---

## 6. Tu primera respuesta

1. Confirma en 3 líneas que entendiste el reparto de hoy.
2. Asigna las tareas 1 a 4 a Claude y a Codex. Avísale a Lance antes de lanzar a los agentes.
3. Cuando él diga «dale», guíalo en la opción A, un comando a la vez, mientras los agentes trabajan.
