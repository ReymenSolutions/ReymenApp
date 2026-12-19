#!/usr/bin/env bash
# Copia la base de PRODUCCIÓN al ambiente de prueba y la limpia (prisma/sanitize-test.ts) antes de abrirla:
# teléfonos y correos ficticios, automatizaciones en pausa, llaves y contraseñas nuevas.
#   sudo ./deploy/test/clone-prod.sh
# A producción solo se le LEE (pg_dump). Reemplaza TODO lo que haya en la base de prueba.
source "$(dirname "$0")/common.sh"
need_env

POS_TEST_DIR="${POS_TEST_DIR:-$(cd .. && pwd)/pos}"

database_url="$(envval DATABASE_URL)"
if [[ ! "$database_url" =~ ^postgresql://reymen_test:[^/@?#]+@reymen-test-postgres:5432/reymen_test$ ]] || [ "$PROD_DB_CONTAINER" = "$DB_CONTAINER_TEST" ]; then
  echo "✗ Revisa las conexiones: se requiere la base dedicada de TEST y un origen distinto." >&2
  exit 1
fi
allowlist="$(sudo sed -n 's/^TEST_CLONE_LOGIN_ALLOWLIST=//p' .env.test)"
if [ -z "${allowlist//[[:space:],]/}" ]; then
  echo "✗ Configura TEST_CLONE_LOGIN_ALLOWLIST en .env.test antes de clonar." >&2
  exit 1
fi

echo "Esto reemplaza los datos visibles en TEST. La base anterior se conserva para recuperación."
read -r -p "Escribe CLONAR para continuar: " ok
[ "$ok" = "CLONAR" ] || { echo "Cancelado."; exit 1; }

exec 9>/run/lock/reymen-test-clone.lock
flock -n 9 || { echo "✗ Ya hay un clonado en curso." >&2; exit 1; }

umask 077
workspace="$(mktemp -d)"
clone_id="$(date -u +%Y%m%d%H%M%S)_$$"
candidate="reymen_test_candidate_$clone_id"
previous="reymen_test_previous_$clone_id"
candidate_created=false
app_stopped=false
swapped=false
test_db() { sudo docker exec "$DB_CONTAINER_TEST" "$@"; }
cleanup() {
  local status=$?
  if "$candidate_created" && ! "$swapped"; then
    test_db dropdb -U reymen_test --if-exists --force "$candidate" >/dev/null || echo "✗ No se pudo eliminar la base candidata aislada: $candidate" >&2
  fi
  if "$app_stopped" && ! "$swapped"; then
    tcompose up -d app || echo "✗ No se pudo reiniciar la app con la base anterior." >&2
  fi
  sudo rm -rf -- "$workspace"
  return "$status"
}
trap cleanup EXIT

tcompose up -d --wait test-postgres
build_tools

echo "→ Respaldando producción (solo lectura) ..."
dump="$workspace/produccion.dump"
sudo docker exec "$PROD_DB_CONTAINER" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-privileges' > "$dump"
[ -s "$dump" ] || { echo "✗ No se pudo respaldar producción." >&2; exit 1; }

echo "→ Restaurando una base candidata aislada ..."
test_db createdb -U reymen_test "$candidate"
candidate_created=true
sudo docker exec -i "$DB_CONTAINER_TEST" pg_restore -U reymen_test -d "$candidate" --exit-on-error --no-owner --no-privileges < "$dump"
orgs_count="$(test_db psql -U reymen_test -d "$candidate" -At -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM "Organization"')"
[ "$orgs_count" -ge 1 ] || { echo "✗ La copia restaurada no contiene negocios." >&2; exit 1; }

candidate_url="${database_url%/*}/$candidate"
echo "→ Aplicando migraciones y saneando la base candidata ..."
tools_at "$candidate_url" reymen-test-tools npx prisma migrate deploy
posdir="$workspace/pos"
mkdir "$posdir"
tools_at "$candidate_url" -e TEST_CLONE_LOGIN_ALLOWLIST="$allowlist" -v "$posdir:/out" reymen-test-tools npx tsx prisma/sanitize-test.ts /out/pos.json

echo "→ Activando la copia saneada ..."
app_stopped=true
tcompose stop app
test_db psql -U reymen_test -d postgres -v ON_ERROR_STOP=1 -c "BEGIN; ALTER DATABASE reymen_test RENAME TO $previous; ALTER DATABASE $candidate RENAME TO reymen_test; COMMIT;"
swapped=true
echo "✓ Base TEST anterior conservada como $previous."

# POS de prueba: misma llave nueva de cada negocio y su código de enlace.
if [ -f "$POS_TEST_DIR/.env.test" ] && [ -s "$posdir/pos.json" ]; then
  orgs="$(sudo cat "$posdir/pos.json")"
  sudo sed -i "s|^REYMEN_ORGS=.*|REYMEN_ORGS=$orgs|" "$POS_TEST_DIR/.env.test"
  (cd "$POS_TEST_DIR" && sudo docker compose --env-file .env.test -f docker-compose.test.yml up -d --force-recreate pos-test >/dev/null) \
    && echo "✓ POS de prueba actualizado con las llaves nuevas." \
    || echo "⚠ No se pudo reiniciar el POS de prueba; corre su deploy/test-update.sh." >&2
fi
tcompose up -d app
wait_healthy
echo "  Entra con una de las cuentas autorizadas del ambiente de prueba."
