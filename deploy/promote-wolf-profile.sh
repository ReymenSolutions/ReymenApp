#!/usr/bin/env bash
# Run AFTER production code/migrations are updated. Default is read-only preview.
# sudo /home/emilianorm/reymen-ai-ops-preview/deploy/promote-wolf-profile.sh [--apply]
set -euo pipefail
cd "$(dirname "$0")/.."
mode=preview
case "${1:-}" in '') ;; --apply) mode=apply ;; *) echo 'Use no argument (preview) or --apply'; exit 1;; esac
[ "$(git -c safe.directory="$(pwd)" rev-parse --abbrev-ref HEAD)" = main ] || { echo 'Requires production main checkout'; exit 1; }
[ -f docker/docker-compose.preview.yml ] || { echo 'Production local compose is required'; exit 1; }
prod_app="${APP_CONTAINER:-reymen-ai-ops-preview}"
prod_db="${DB_CONTAINER:-reymen-ai-ops-preview-postgres}"
test_app="${TEST_APP_CONTAINER:-reymen-test-app}"
test_db="${TEST_DB_CONTAINER:-reymen-test-postgres}"
image="${MIGRATOR_IMAGE:-reymen-ai-ops-migrator}"
# Keep this private: the temporary export contains account password hashes for NEW users only.
umask 077
transfer_dir="$(mktemp -d /tmp/reymen-wolf-transfer.XXXXXX)"
trap 'rm -f "$transfer_dir/wolf-profile.json"; rmdir "$transfer_dir"' EXIT
source_url="$(docker exec "$test_app" printenv DATABASE_URL)"
target_url="$(docker exec "$prod_app" printenv DATABASE_URL)"
[ -n "$source_url" ] && [ -n "$target_url" ] && [ "$source_url" != "$target_url" ] || { echo 'Invalid or identical databases'; exit 1; }
source_network="$(docker inspect "$test_db" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' | awk '{print $1}')"
target_network="$(docker inspect "$prod_db" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' | awk '{print $1}')"
[ -n "$source_network" ] && [ -n "$target_network" ] || { echo 'Missing database network'; exit 1; }
docker run --rm --network "$source_network" -e DATABASE_URL="$source_url" -e REYMEN_ENV=test -v "$(pwd)/scripts/promote-wolf-profile.mjs:/app/scripts/promote-wolf-profile.mjs:ro" "$image" node scripts/promote-wolf-profile.mjs export > "$transfer_dir/wolf-profile.json"
docker run --rm --network "$target_network" -e DATABASE_URL="$target_url" -e REYMEN_ENV=production -v "$transfer_dir:/transfer:ro" -v "$(pwd)/scripts/promote-wolf-profile.mjs:/app/scripts/promote-wolf-profile.mjs:ro" "$image" node scripts/promote-wolf-profile.mjs preview
if [ "$mode" = apply ]; then
  mkdir -p backups
  backup="backups/antes-de-perfil-wolf-$(date +%Y%m%d-%H%M%S).dump"
  docker exec "$prod_db" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup"
  [ -s "$backup" ] || { echo 'Empty backup: transfer stopped'; exit 1; }
  docker run --rm --network "$target_network" -e DATABASE_URL="$target_url" -e REYMEN_ENV=production -v "$transfer_dir:/transfer:ro" -v "$(pwd)/scripts/promote-wolf-profile.mjs:/app/scripts/promote-wolf-profile.mjs:ro" "$image" node scripts/promote-wolf-profile.mjs apply
  echo "Production profile updated. Backup: $backup"
else
  echo 'Preview only. No changes applied. Use --apply to transfer the authorized Wolf profile.'
fi
