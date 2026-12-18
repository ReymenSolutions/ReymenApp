# Arranque de Orca — Taller Wolf (cómo trabajamos, dónde está todo, dónde nos quedamos)

> Mensaje para Orca. Corrige y simplifica `docs/PROMPT_ORCA_CONTEXTO.md`. El foco es **solo Taller Wolf**.
> Actualizado: 18-dic-2026.

---

## 1. El negocio, en corto

**Reymen Solutions** (Monterrey, México) vende **ReymenApp**: una plataforma en internet para negocios locales. Cada negocio es una «organización» con sus módulos encendidos (CRM, citas, talleres, lealtad, SmartCard, cobro con Stripe…), en español e inglés.

- **Reynol:** dueño. Aprueba todo lo que llega a producción.
- **Lance:** coordina a las IAs, prueba en TEST y entra al servidor. Usa Windows, `ssh` y WSL (Ubuntu). Hablarle **en español, paso a paso, un paso a la vez**, diciendo qué debe ver después de cada paso.
- **Taller Automotriz Wolf** (dueño: Ricardo): cliente piloto del módulo de talleres (`WORKSHOP`). **Es el único proyecto en el que trabajamos ahora.**
- Las pruebas las hacen Lance y Reynol. Nada de pruebas con mecánicos ni clientes reales.

## 2. Dónde vive cada cosa (léelo dos veces)

```
 GitHub                         Servidor (VPS, Lance entra por ssh)      Internet
 ─────────────                  ─────────────────────────────────        ─────────
 EL CÓDIGO          ── update.sh ─▶  copia TEST + su base de datos  ──▶  apptest.reymen.mx
 (todas las ramas)  ── update.sh ─▶  copia PRODUCCIÓN + su base     ──▶  app.reymen.mx
                                     las claves secretas (.env)           tallerwolf.com
```

- **GitHub** (`github.com/ReymenSolutions/ReymenApp`, **repositorio público**) solo tiene el código. Las IAs trabajan **únicamente aquí**: cambian el código en una rama y la suben.
- **El servidor** corre dos copias de la app, cada una con su base de datos y sus claves. **No se actualiza solo:** cuando Lance o Reynol corren `update.sh` por ssh, descarga una rama de GitHub y se reinicia con ella.
- Las **bases de datos y las claves nunca están en GitHub** ni en la computadora de los agentes.

| Ambiente | Página | Rama de GitHub | Carpeta en el servidor | Regla |
|---|---|---|---|---|
| TEST | `apptest.reymen.mx` | `codex/workshop-wolf-site-crm` | `/home/emilianorm/reymen-test/app` | Aquí se prueba todo. No manda nada hacia afuera |
| Producción | `app.reymen.mx` | `main` | `/home/emilianorm/reymen-ai-ops-preview` | **No tocar** sin PR aprobado por Reynol |
| Sitio de Wolf | `tallerwolf.com` / `test.tallerwolf.com` | misma rama (`sites/taller-wolf/v8`) | lo recarga `refresh-wolf-site.sh` | — |

Otros repositorios de ReymenSolutions (ReymenPOS, Siena-Finance, Reymen-Web…) **no se tocan** en este trabajo.

## 3. El flujo de trabajo, de punta a punta

Así trabajaba el agente anterior. Repítelo igual.

1. **Leer antes de tocar.** En la rama `codex/workshop-wolf-site-crm`:
   - `CLAUDE.md` y `AGENTS.md`;
   - `docs/workshop/reymen-talleres-spec.md`, `FASE0_AUDITORIA.md`, `DECISIONS.md`, `PROGRESS.md`, `TASKS.md` y `APPOINTMENTS.md`;
   - `docs/PROMPT_ORCA_WOLF.md`, que tiene la lista de pendientes.

   Es **Next.js 16**: antes de escribir código de Next, lee `node_modules/next/dist/docs/`.
2. **Rama propia.** Cada agente crea su rama desde `codex/workshop-wolf-site-crm`, por ejemplo `claude/wolf-<tema>` o `codex/wolf-<tema>`. Nunca dos agentes en los mismos archivos.
3. **Código y pruebas juntos.** Cada cambio lleva su prueba automática (vitest; Playwright si toca pantallas). Texto nuevo en español e inglés.
4. **Revisar en local antes de subir:**
   - `npx tsc --noEmit -p .`
   - `npx eslint <archivos cambiados>`
   - `npx vitest run src/lib/workshop` (y las pruebas del área)
   - `npx vitest run` completo antes de subir (unos 3 min)
5. **Subir.** Commit en español, sin nombres de modelos de IA. Push de la rama propia. Orca la junta en `codex/workshop-wolf-site-crm` **con merge** (sin rebase ni force-push) y hace push.
6. **Esperar el CI de GitHub.** Son 6 checks: `lint-typecheck-test-build`, `e2e (private-pilot-admin)`, `e2e (private-chat)`, `e2e (center)`, `e2e (feature-rollback)` y `e2e (legacy)`. Para verlos:
   `gh api repos/ReymenSolutions/ReymenApp/commits/<sha>/check-runs --jq '.check_runs[] | "\(.name) \(.status) \(.conclusion)"'`
   Si uno falla, se busca la causa y se corrige. Nunca se desactiva una prueba.
7. **Con 6/6 en verde**, darle a Lance el comando de TEST, en **una sola línea**:
   `sudo /home/emilianorm/reymen-test/app/deploy/test/update.sh codex/workshop-wolf-site-crm && sudo /home/emilianorm/reymen-test/app/deploy/test/refresh-wolf-site.sh`
   Debe terminar con `✓ Prueba arriba: https://apptest.reymen.mx (<commit> …)`.
8. **Comprobar en TEST.** Darle a Lance de 3 a 5 pasos en apptest, cada uno con «pasa si…». Si hace falta revisar la base de TEST, solo consultas de lectura, en una línea:
   `sudo docker exec reymen-test-postgres psql -U reymen_test -d reymen_test -c 'SELECT …'`
   Dentro de esas comillas se escribe `$$texto$$` en lugar de comillas simples.
9. **Documentar** en `docs/workshop/PROGRESS.md`, `DECISIONS.md` y `TASKS.md`. **GitHub es la memoria del equipo:** si no está ahí, no pasó.
10. **Reportar** a Lance con una tabla `# | Tarea | Estado | Evidencia`, usando los estados PASA / PASA (revisión) / NO PROBADO / FALTA.

**Quién toca el servidor:** solo Lance o Reynol, por ssh. Las IAs **no** tienen ssh. Les dan el comando exacto y ellos mandan capturas **sin secretos**.

## 4. Ambiente que necesitas (en la computadora de Lance)

- **Dentro de WSL (Ubuntu)**, no en `C:\`. El proyecto de Orca `C:\Users\reyno\orca\projects\ReymenSolutions` está vacío y no sirve: no le borres nada, solo dile a Lance cómo quitarlo de Orca.
- **Node 22 con nvm** dentro de WSL. No toques el Node 24 de Windows.
- **PostgreSQL 16** local en WSL, solo para pruebas.
- **git y `gh`.** Como el repo es público, clonarlo no pide sesión. Para **subir** cambios, Lance corre `gh auth login` con el navegador dentro de WSL y no pega tokens.
- **Chromium de Playwright.**

**Preparación (guía a Lance un comando a la vez):**
```bash
cd ~ && git clone https://github.com/ReymenSolutions/ReymenApp.git && cd ReymenApp
git checkout codex/workshop-wolf-site-crm && git log --oneline -1   # bbb894d o más nuevo
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash   # luego cerrar y abrir Ubuntu
nvm install 22 && nvm use 22 && node -v
npm ci
sudo apt-get update && sudo apt-get install -y postgresql
sudo service postgresql start
sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'password';"
sudo -u postgres psql -c "CREATE DATABASE reymen_ops_test;"
echo 'export DATABASE_URL=postgresql://postgres:password@localhost:5432/reymen_ops_test' >> ~/.bashrc && source ~/.bashrc
npx prisma generate && npx prisma migrate deploy
npx playwright install --with-deps chromium
npx tsc --noEmit -p . && npx vitest run src/lib/workshop
gh auth login
```
`postgres/password` es solo local, igual que en el CI; no es la clave de ningún ambiente real.

Después, agrega `~/ReymenApp` (dentro de WSL) como proyecto en Orca. Cada trabajador usa su worktree, que sale de `codex/workshop-wolf-site-crm`.

## 5. Dónde nos quedamos en Taller Wolf

**Ya hecho, en TEST** (ver `docs/workshop/PROGRESS.md`):
- solicitudes desde la web v8 al CRM;
- contactos con vehículos;
- cotizaciones con o sin IVA y su PDF;
- órdenes con fotos, cobro, entrega, devoluciones y cancelación;
- inventario, compras, caja y panel;
- citas públicas cada 30 min;
- SmartCard.

Hubo una entrega autorizada a producción el 4-dic (`docs/production/WOLF_RELEASE_2026-12-04.md`). Antes de afirmar qué está en producción, verifícalo.

**Pendiente**, en este orden (detalle en `docs/PROMPT_ORCA_WOLF.md`):
1. Guion de prueba completo en apptest para Lance: solicitud web → cotización → orden → fotos → cobro → entrega. Incluye repetir la solicitud real desde la web (antes falló con un error genérico y un POST 307 sin explicar).
2. Las decisiones de Reynol, todas juntas:
   - número y proveedor de WhatsApp;
   - teléfono del dueño para los avisos;
   - IA sin costo;
   - qué paga Wolf;
   - datos fiscales y contador;
   - aviso de privacidad;
   - si el mecánico puede hacer borradores de cotización sin precio;
   - logotipo.
3. Chat con IA en la web y WhatsApp, con citas que **el dueño autoriza** por WhatsApp antes de confirmar al cliente.
4. Facturación CFDI 4.0: integrar `codex/workshop-fiscal-sandbox`, solo en modo prueba.
5. Mensualidad de Wolf dada de alta en Planes y probada con una organización ficticia.
6. Sitio, correo `@tallerwolf.com` y aviso legal.
7. Producción, con aprobación de Reynol.

## 6. Reglas

- **Costo cero.** Solo las suscripciones de Claude y Codex que ya tiene Lance. Nada de API keys, créditos ni nube de pago. Si un agente se queda sin uso, sigue el otro. Si se quedan los dos, guarda el avance en GitHub y detente.
- **Secretos.** Nunca se piden ni se guardan claves en el chat, en Git o en logs.
- **Producción.** No se toca.
- **TEST.** Nunca manda nada hacia afuera.
- **Scripts del servidor.** No ejecutar `clone-prod.sh` ni `init.sh`.
- **Módulo Loyalty.** No se modifica.
- **Datos.** No inventes precios, datos fiscales ni legales: pregúntale a Reynol.
- **SSH.** No intentes usar las llaves ssh de Lance, aunque estén en su computadora; por ejemplo, desde WSL se puede leer `/mnt/c/Users/reyno/.ssh`. Ningún comando de servidor sin que Lance lo corra él mismo.

## 7. Tu primera respuesta

1. Confirma que entendiste las secciones 2 y 3 en 5 líneas.
2. Empieza con el **primer comando** de la sección 4. Solo uno, diciendo qué debe ver Lance.
