#!/usr/bin/env bash
# Default: read-only audit. --apply: backup, reconcile and audit again.
set -euo pipefail
cd "$(dirname "$0")/.."
mode=preview
case "${1:-}" in '') ;; --apply) mode=apply ;; *) echo 'Usa sin argumentos (revisión) o --apply'; exit 1;; esac
[ "$(id -u)" = 0 ] && [ -f docker/docker-compose.preview.yml ] || { echo 'Ejecuta con sudo en la copia de producción.'; exit 1; }
[ "$(git -c safe.directory="$(pwd)" rev-parse --abbrev-ref HEAD)" = main ] || { echo 'Requiere main de producción.'; exit 1; }
app=reymen-ai-ops-preview
database=reymen-ai-ops-preview-postgres
url="$(docker exec "$app" printenv DATABASE_URL)"
network="$(docker inspect "$database" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' | awk '{print $1}')"
[ -n "$url" ] && [ -n "$network" ] || { echo 'Base o red de producción no disponible.'; exit 1; }
run() {
  docker run --rm --network "$network" -e DATABASE_URL="$url" -e REYMEN_ENV=production \
    -v "$(pwd)/scripts/activate-wolf-loyalty-production.ts:/app/scripts/activate-wolf-loyalty-production.ts:ro" \
    -v "$(pwd)/src/lib/loyalty/wolf-production.ts:/app/src/lib/loyalty/wolf-production.ts:ro" \
    -v "$(pwd)/src/lib/loyalty/wolf-plans.ts:/app/src/lib/loyalty/wolf-plans.ts:ro" \
    -v "$(pwd)/src/lib/loyalty/branding.ts:/app/src/lib/loyalty/branding.ts:ro" \
    reymen-ai-ops-migrator npx tsx scripts/activate-wolf-loyalty-production.ts "$@"
}
run
if [ "$mode" = apply ]; then
  umask 077
  mkdir -p backups
  backup="backups/antes-de-beneficios-wolf-$(date +%Y%m%d-%H%M%S).dump"
  docker exec "$database" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup"
  [ -s "$backup" ] || { echo 'Respaldo vacío; no se activó nada.'; exit 1; }
  run --apply
  run
  echo "✓ Revisión final completada. Respaldo: $backup"
fi
