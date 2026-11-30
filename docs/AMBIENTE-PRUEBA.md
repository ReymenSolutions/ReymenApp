# Ambiente de prueba (apptest / postest)

Una copia completa de Reymen y del POS para probar cambios **antes** de llevarlos a producción. Corre en el mismo
VPS, pero con su propia base, sus propios contenedores y sus propias llaves.

| | Producción | Prueba |
|---|---|---|
| Reymen | `app.reymen.mx` · `reymen-ai-ops-preview` | `apptest.reymen.mx` · `reymen-test-app` |
| POS | `pos.reymen.mx` · `reymen-pos` | `postest.reymen.mx` · `reymen-pos-test` |
| Base | `reymen-ai-ops-preview-postgres` | `reymen-test-postgres` |
| Carpeta | `/home/emilianorm/reymen-ai-ops-preview` | `/home/emilianorm/reymen-test/app` y `/pos` |
| Qué rama | siempre `main` | la que quieras probar |

## Qué la hace segura

- **Nada sale hacia afuera.** `.env.test` no tiene llaves de correo, push, Wallet, Stripe, SmartCard ni IA de pago,
  y n8n apunta a ningún lado. Los correos solo llegan a quienes pongas en `TEST_EMAIL_ALLOWLIST`.
- **La copia de producción se limpia antes de abrirse** (`prisma/sanitize-test.ts`):
  - teléfonos y correos de contactos, clientes, Lealtad y proveedores se cambian por ficticios;
  - las automatizaciones quedan en pausa y los canales de WhatsApp/Meta apagados;
  - las llaves de cada negocio son nuevas;
  - solo las cuentas activas indicadas en `TEST_CLONE_LOGIN_ALLOWLIST` conservan acceso en el clon. Usan la contraseña de TEST y empiezan sin sesiones previas;
  - Workshop conserva folios, relaciones, estados y montos. Los nombres de contactos del taller, datos de vehículos, fotos, notas y demás campos identificables de Workshop se sustituyen por datos de prueba o se limpian;
  - otros módulos pueden conservar nombres, texto libre, menú, ventas e historial.
- **A producción solo se le lee.** El clon usa `pg_dump`; los scripts se niegan a correr en la carpeta de producción
  y la limpieza se niega a correr contra la base de producción.
- **Franja amarilla «AMBIENTE DE PRUEBA»** en todas las pantallas, y «PRUEBA ·» en el título de la pestaña.

## Instalación (una sola vez)

1. **DNS:** registros `A` de `apptest` y `postest` hacia la IP del VPS.
2. **Copias del código** (se clonan con las mismas llaves de GitHub que producción):

```bash
P=/home/emilianorm; PROD=$P/reymen-ai-ops-preview; POSPROD=$(ls -d /home/*/reymen-pos | head -1); O=$(stat -c %U $POSPROD)
sudo -u emilianorm -H mkdir -p $P/reymen-test
sudo -u emilianorm -H git clone "$(sudo -u emilianorm -H git -C $PROD remote get-url origin)" $P/reymen-test/app
sudo -u $O -H git clone "$(sudo -u $O -H git -C $POSPROD remote get-url origin)" /tmp/reymen-pos-test && sudo mv /tmp/reymen-pos-test $P/reymen-test/pos
```

3. **Llaves de prueba y primer despliegue:**

```bash
T=/home/emilianorm/reymen-test; sudo $T/app/deploy/test/init.sh && sudo $T/app/deploy/test/update.sh main && sudo $T/pos/deploy/test-update.sh main
```

4. **Si necesitas refrescar TEST**, edita `.env.test` y pon los correos de las cuentas activas autorizadas, separados por coma, en `TEST_CLONE_LOGIN_ALLOWLIST`. Ejecuta `clone-prod.sh` solo cuando esté autorizado reemplazar los datos visibles de TEST.

El proceso restaura, migra y sanea una base candidata aislada. Si falla uno de esos pasos, la base activa se conserva. Al activar la copia, el script muestra el nombre `reymen_test_previous_…` de la base anterior retenida. Si falla el arranque después del intercambio, conserva esa base y coordina la reversión con el responsable de TEST. Limita el acceso a las bases retenidas y dales una fecha de retiro. Una base anterior a esta corrección puede conservar datos históricos sin sanear.

Al clonar, los **códigos de enlace del POS de prueba** se usan en `postest.reymen.mx` → Admin → Conexión.
La contraseña de prueba para las cuentas autorizadas se consulta en el VPS:

```bash
sudo grep TEST_PASSWORD /home/emilianorm/reymen-test/app/.env.test
```

## Uso diario

| Para | Comando |
|---|---|
| Probar una rama en Reymen | `sudo /home/emilianorm/reymen-test/app/deploy/test/update.sh claude/la-rama` |
| Probar una rama en el POS | `sudo /home/emilianorm/reymen-test/pos/deploy/test-update.sh claude/la-rama` |
| Refrescar los datos con una copia nueva de producción | `sudo /home/emilianorm/reymen-test/app/deploy/test/clone-prod.sh` |
| Volver a `main` en prueba | los mismos comandos con `main` |

Flujo de un cambio: PR → se despliega su rama en prueba → se revisa en `apptest` / `postest` → se fusiona a `main` →
se despliega a producción con `deploy/update.sh` (sin cambios).

## POS de prueba en una tablet

El APK de producción abre siempre `pos.reymen.mx`. Para probar el POS:

- **en el navegador:** `https://postest.reymen.mx` (todo menos imprimir por USB);
- **con impresora:** un APK de prueba que abra `postest.reymen.mx` («Reymen POS Prueba»), instalado solo en la tablet de pruebas.

## Notas

- Las migraciones de una rama se aplican **solo** a la base de prueba. Si después regresas a una rama sin esa
  migración, refresca con `clone-prod.sh`.
- El ambiente de prueba no tiene reloj (cron): los recordatorios y seguimientos no corren solos ahí.
- Los textos de las conversaciones se copian tal cual (sin teléfonos ni correos): da acceso a prueba solo a quien
  ya ve producción.

### Actualizar Workshop y la web privada de Taller Wolf juntos

Con el CI en verde, ejecuta en el VPS:

```bash
sudo /home/emilianorm/reymen-test/app/deploy/test/update.sh codex/workshop-wolf-site-crm && sudo /home/emilianorm/reymen-test/app/deploy/test/refresh-wolf-site.sh
```

La recarga utiliza el sitio y la contraseña ya configurados. Localiza un único contenedor nginx-proxy compatible en `proxy-net` y verifica la configuración de Nginx. Si no puede identificarlo, el sitio conserva su contenedor previo y hay que revisar el proxy. Si ese proxy se recrea y cambia de IP, vuelve a ejecutar `refresh-wolf-site.sh`. Valida el formulario en TEST con dos conexiones distintas autorizadas y comprueba que el log del sitio privado muestra IP de cliente separada.
