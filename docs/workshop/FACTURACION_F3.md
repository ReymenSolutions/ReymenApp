# Ensayo de la revisión fiscal de Taller Wolf

**NO PROBADO (local)** para PostgreSQL, migraciones, integración, concurrencia real, navegador, Nginx y Facturapi. **Aplicar las migraciones y verificar su estado antes de publicar el código, incluso con la función apagada.** La migración de simulaciones crea las tablas y la de anulación añade campos que consume el cliente nuevo. No desplegar ni conectar a bases operativas durante este ensayo.

## Migraciones e integración en la nube

Usar la raíz de esta rama, Bash, Node 22, Git con historial y PostgreSQL 16 local desechable con el rol postgres ya autorizado en loopback. Sin archivos de secretos ni servicios externos. Instalar antes las dependencias y Chromium. Las bases deben ser nuevas. Si existe alguna, detenerse. El escenario anterior al cambio de nombre de F1 requiere el ensayo manual descrito más abajo.

```bash
set -euo pipefail
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres
export NEXT_TELEMETRY_DISABLED=1 WORKSHOP_FISCAL_SANDBOX_ENABLED=false
export WORKSHOP_FISCAL_SANDBOX_ISSUERS='[]'
base=postgresql://postgres@127.0.0.1:5432
export DATABASE_URL="$base/f3_vacia"
npm ci
npx playwright install --with-deps chromium
npx prisma validate
npx prisma generate
npx tsc --noEmit -p .
npx eslint .
tmp=$(mktemp -d)
for db in f3_vacia f3_reventa f3_test f3_previa fiscal_browser_test; do
  createdb "$db"
done
# Reventa ya aplicada, TEST con F1 y versión inicial de F3, respectivamente.
for pair in f3_reventa:e259d73 f3_test:3d7d821 f3_previa:7f89926; do
  db=${pair%:*}
  rev=${pair#*:}
  mkdir "$tmp/$rev"
  git archive "$rev" prisma/schema.prisma prisma/migrations | tar -x -C "$tmp/$rev"
  export DATABASE_URL="$base/$db"
  npx prisma migrate deploy --schema "$tmp/$rev/prisma/schema.prisma"
  npx prisma migrate status --schema "$tmp/$rev/prisma/schema.prisma"
done
for db in f3_vacia f3_reventa f3_test f3_previa fiscal_browser_test; do
  export DATABASE_URL="$base/$db"
  npx prisma migrate deploy
  npx prisma migrate status
  npx prisma migrate deploy
  test "$(psql -XAt -v ON_ERROR_STOP=1 "$DATABASE_URL" -c 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')" = 132
  pg_dump --schema-only --no-owner --no-privileges "$DATABASE_URL" |
    sed -E '/^\\(un)?restrict /d' > "$tmp/$db.sql"
  diff -u "$tmp/f3_vacia.sql" "$tmp/$db.sql"
done
export DATABASE_URL="$base/f3_test" TEST_DATABASE_URL="$base/f3_test"
npx vitest run --no-file-parallelism src/lib/workshop src/components/workshop \
  src/actions/workshop.test.ts src/actions/workshop.integration.test.ts \
  src/app/api/workshop src/proxy.test.ts src/app/api/v1/appointments/due-reminders/route.test.ts
export DATABASE_URL="$base/fiscal_browser_test" TEST_DATABASE_URL="$base/fiscal_browser_test"
FISCAL_E2E_DISPOSABLE=true npx playwright test --config=playwright.fiscal.config.ts
```

En f3_test se esperan dos migraciones nuevas, en f3_previa solo la anulación. El segundo despliegue debe quedar sin pendientes. Comparar los esquemas, incluidas restricciones, índices y claves foráneas. Si difieren, detener el ensayo. El navegador usa registros sintéticos, variables efímeras y servidor local. No hay asociación con el PAC.

**Si una base ya tiene 20261218090000_workshop_fiscal_sandbox**, no aplicar el nombre nuevo directamente. Reproducir primero en otro clúster desechable el [escenario de F1 con comprobación de checksum y cambio de nombre](FACTURACION_F1.md) desde la revisión 146ad0f, hasta comprobar las 130 migraciones. El ajuste de historial de esa guía se limita a la copia sintética f1_previa. Volver al código de esta rama y ejecutar estos comandos en la misma copia ya conciliada.

```bash
set -euo pipefail
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/f1_previa
npx prisma migrate deploy
npx prisma migrate status
test "$(psql -XAt -v ON_ERROR_STOP=1 "$DATABASE_URL" -c 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')" = 132
```

Verificar además con dos sesiones concurrentes de prueba que al competir un timbrado simulado con la devolución el bloqueo de orden solo permita una operación. Comprobar que la anulación repetida conserve autor, fecha y motivo originales y que otra organización no acceda al historial. En un Nginx aislado, comprobar que una descarga de prueba no deje el parámetro token en registros de acceso, error o telemetría.

## Confirmación pendiente de Facturapi

La prueba local reproduce la proyección con dobles, sin llamar al proveedor.

```bash
npx vitest run src/lib/workshop/fiscal/recovery.test.ts src/lib/workshop/fiscal/flow.test.ts
```

Ensayo futuro solo con autorización, proveedor de prueba sin costo, datos sintéticos y respuesta de la organización esperada con `livemode=false`. No habilitar Wolf para hacerlo. No crear claves ni usar datos del taller. Los flujos automáticos de la nube anteriores funcionan sin el proveedor.

1. Preparar dos casos con dos conceptos iguales de cantidad 1, precio neto 100.03, IVA 16 % y precio sin impuesto. El primero tiene ambos conceptos cotizados y el segundo un adicional. Comparar los conceptos enviados y verificar que la proyección es 232.07 en ambos. Caja conserva respectivamente 232.07 y 232.06. El segundo debe explicar la diferencia y no generar ninguna solicitud de emisión.
2. En el entorno aislado, enviar una sola vez el caso compatible con la proyección. Anotar subtotal, IVA y total del JSON y del XML por concepto y comprobante. Un total de 232.06 indicaría que la hipótesis de 232.07 falla. No omitir la protección para emitir el segundo caso.
3. Contrastar también cantidad 1.333 por precio 10.01, con proyección 15.48. Usar un caso sintético independiente del taller en el banco de pruebas del proveedor si el redondeo local impide prepararlo. Comparar con 15.47 al redondear el neto por concepto antes de aplicar el impuesto. Conservar un identificador externo y una clave de idempotencia por caso.
4. Ante respuesta perdida consultar por identidad antes de cualquier reintento. Si hay discrepancia, conservar ID y UUID, conciliar o cancelar y detener la activación. Corregir únicamente la hipótesis de `projectedPacTotal`, actualizar los ejemplos y repetir el ensayo. Nunca compensar en Caja. Verificar también el estado de cancelación antes y después del envío, incluido el caso de respuesta sin `cancellation_status`.
