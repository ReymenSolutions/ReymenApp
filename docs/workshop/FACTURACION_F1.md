# F1 · Ensayo de migraciones en la nube

**NO PROBADO (local)**. Ejecutar en Bash desde la raíz del merge F1, en un entorno aislado sin archivos de secretos, con Node 22, PostgreSQL 16 local desechable, cliente PostgreSQL y Git con ambos padres disponibles. Utilizar un clúster de pruebas nuevo con el rol local postgres autorizado por el entorno, sin credenciales de terceros. Las bases deben ser nuevas. No conectar a TEST ni producción. Instalar dependencias y Chromium antes de bloquear salidas externas. Mantener solo loopback durante las pruebas.

## Preparación y dos primeros escenarios

```bash
set -euo pipefail
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres
export NEXT_TELEMETRY_DISABLED=1 WORKSHOP_FISCAL_SANDBOX_ENABLED=false
export WORKSHOP_FISCAL_SANDBOX_ISSUERS='[]'
base=postgresql://postgres@127.0.0.1:5432
export DATABASE_URL="$base/f1_vacia"
npm ci
npx playwright install --with-deps chromium
npx prisma validate
npx prisma generate
tmp=$(mktemp -d)
for rev in e259d73 5022772; do
  mkdir "$tmp/$rev"
  git archive "$rev" prisma/schema.prisma prisma/migrations | tar -x -C "$tmp/$rev"
done
old=20261218090000_workshop_fiscal_sandbox
new=20261230090000_workshop_fiscal_sandbox
cmp "$tmp/5022772/prisma/migrations/$old/migration.sql" "prisma/migrations/$new/migration.sql"
for db in f1_vacia f1_reventa f1_previa fiscal_browser_test; do
  createdb "$db"
done
# 1. Instalación limpia.
npx prisma migrate deploy
npx prisma migrate status
# 2. TEST histórico con Reventa completa. El segundo deploy solo debe aplicar la fiscal.
export DATABASE_URL="$base/f1_reventa"
npx prisma migrate deploy --schema "$tmp/e259d73/prisma/schema.prisma"
npx prisma migrate status --schema "$tmp/e259d73/prisma/schema.prisma"
npx prisma migrate deploy
npx prisma migrate status
```

## Tercer escenario, con fiscal previa

Continuar en la misma sesión. El primer deploy reproduce la rama fiscal original en una base nueva. Para un inventario de una copia existente usar únicamente la consulta SELECT y el estado de Prisma antes de decidir. Un estado pendiente o divergente respecto a F1 exige revisión. No lanzar directamente el deploy integrado. Sin conciliar, el primer ADD COLUMN de WorkshopQuoteItem encontraría una columna existente y Prisma bloquearía los despliegues siguientes hasta resolver el fallo. No se prevé pérdida de datos. NO PROBADO (local).

```bash
export DATABASE_URL="$base/f1_previa"
npx prisma migrate deploy --schema "$tmp/5022772/prisma/schema.prisma"
npx prisma migrate status --schema "$tmp/5022772/prisma/schema.prisma"
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" <<'SQL'
SELECT migration_name, checksum, finished_at, rolled_back_at
FROM "_prisma_migrations"
WHERE migration_name LIKE '%workshop_fiscal_sandbox';
SQL
```

**Paso manual exclusivo del ensayo en f1_previa**. Verificar una única fila anterior, finalizada y sin reversión, con la misma suma que [DECISIONS](DECISIONS.md). Comprobar que los objetos corresponden al SQL anterior. Ante diferencias detenerse. El bloque siguiente cambia únicamente el nombre de la fila en la copia sintética y conserva su identidad, fechas y checksum. No ejecutarlo en una base persistente. No usar `resolve --applied` a ciegas porque dejaría también el nombre antiguo.

```bash
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" <<'SQL'
BEGIN;
LOCK TABLE "_prisma_migrations" IN EXCLUSIVE MODE;
DO $$
BEGIN
  IF current_database() <> 'f1_previa'
     OR (SELECT count(*) FROM "_prisma_migrations"
         WHERE migration_name LIKE '%workshop_fiscal_sandbox') <> 1
     OR EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
     OR to_regclass('"WorkshopInvoice"') IS NULL
     OR to_regclass('"fiscal_one_active_order_invoice"') IS NULL THEN
    RAISE EXCEPTION 'Detener y revisar base, historial y objetos fiscales';
  END IF;
  UPDATE "_prisma_migrations"
     SET migration_name = '20261230090000_workshop_fiscal_sandbox'
   WHERE migration_name = '20261218090000_workshop_fiscal_sandbox'
     AND checksum = '47770cc47e292000910e56c97bf0e799697ce93e4f5cd5a81766dc83fbce3f9a';
  IF NOT FOUND THEN RAISE EXCEPTION 'Nombre o checksum inesperado'; END IF;
END $$;
COMMIT;
SQL
# Debe aplicar solo las migraciones de Reventa pendientes.
npx prisma migrate deploy
npx prisma migrate status
```

## Comparación y pruebas

Cada historial debe contener 130 migraciones completadas y una sola fiscal. Los esquemas deben coincidir, incluidos índices parciales, restricciones y claves foráneas. Se omiten las marcas aleatorias de pg_dump. Si hay diferencias, detenerse y conservar evidencia. No aceptar un restablecimiento de datos.

```bash
for db in f1_vacia f1_reventa f1_previa; do
  export DATABASE_URL="$base/$db"
  npx prisma migrate deploy
  npx prisma migrate status
  test "$(psql -XAt -v ON_ERROR_STOP=1 "$DATABASE_URL" -c "SELECT count(*) FROM \"_prisma_migrations\" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL")" = 130
  test "$(psql -XAt -v ON_ERROR_STOP=1 "$DATABASE_URL" -c "SELECT migration_name FROM \"_prisma_migrations\" WHERE migration_name LIKE '%workshop_fiscal_sandbox'")" = "$new"
  pg_dump --schema-only --no-owner --no-privileges "$DATABASE_URL" |
    sed -E '/^\\(un)?restrict /d' > "$tmp/$db.sql"
  diff -u "$tmp/f1_vacia.sql" "$tmp/$db.sql"
done
export DATABASE_URL="$base/f1_vacia" TEST_DATABASE_URL="$base/f1_vacia"
npx vitest run --no-file-parallelism src/lib/workshop src/proxy.test.ts src/components/workshop/FiscalForms.test.tsx
export DATABASE_URL="$base/fiscal_browser_test"
npx prisma migrate deploy
FISCAL_E2E_DISPOSABLE=true npx playwright test --config=playwright.fiscal.config.ts
```

Vitest sustituye DATABASE_URL con TEST_DATABASE_URL. La ejecución en serie evita colisiones entre organizaciones de prueba. Playwright inicia un servidor nuevo en loopback, usa datos sintéticos y genera material criptográfico efímero. Su lista de asociaciones PAC está vacía. No requiere cuenta, clave de API ni servicio de pago. El preflight operativo `npx tsx scripts/check-workshop-fiscal-sandbox.ts` debe bloquearse sin configuración. La opción `--database` consulta la base y queda fuera de la aceptación sin credenciales.
