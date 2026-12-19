#!/usr/bin/env bash
# Production-only: backup, prepare reception, enable website, then connect the existing SmartCard button.
set -euo pipefail
cd "$(dirname "$0")/.."
[ "$(id -u)" = 0 ] && [ -f docker/docker-compose.preview.yml ] || { echo 'Ejecuta con sudo bash en la copia de producción.'; exit 1; }
[ "$(git -c safe.directory="$(pwd)" rev-parse --abbrev-ref HEAD)" = main ] || { echo 'Producción requiere main.'; exit 1; }
[ -f docker/docker-compose.wolf-production.yml ] && [ ! -L docker/docker-compose.wolf-production.yml ] || { echo 'Primero configura el sitio Wolf de producción.'; exit 1; }
docker image inspect reymen-ai-ops-migrator >/dev/null
app=reymen-ai-ops-preview
database=reymen-ai-ops-preview-postgres
network="$(docker inspect "$database" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' | awk '{print $1}')"
[ -n "$network" ] || { echo 'No se encontró la red de la base de producción.'; exit 1; }
umask 077
[ ! -L backups ] || { echo 'No se acepta backups como enlace.'; exit 1; }
mkdir -p backups
release_env="$(mktemp backups/.wolf-booking-env.XXXXXX)"
release_container=""
release_prepared="$(mktemp backups/.wolf-booking-config.XXXXXX)"
cleanup(){ [ -z "${release_container:-}" ] || docker rm -f "$release_container" >/dev/null 2>&1 || true; rm -f "$release_env" "$release_prepared"; }
trap cleanup EXIT
# Copy only runtime credentials required by this operation; never print or persist the other application secrets.
docker inspect "$app" | python3 -c '
import json,sys
allowed={"DATABASE_URL","SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY"}; values={}
for line in json.load(sys.stdin)[0]["Config"]["Env"]:
    key,_,value=line.partition("=")
    if key in allowed: values[key]=value
if any(not values.get(k) for k in allowed): raise SystemExit("Falta DATABASE_URL o configuración de SmartCard en producción")
for key,value in values.items():
    if "\n" in value or "\r" in value: raise SystemExit("Configuración de entorno inválida")
    print(key+"="+value)
' > "$release_env"
run_release(){
  local status=0
  release_container="$(docker create --network "$network" --env-file "$release_env" -e REYMEN_ENV=production \
    -v "$(pwd)/scripts/release-wolf-booking-production.ts:/app/scripts/release-wolf-booking-production.ts:ro" \
    -v "$(pwd)/src/lib/workshop/wolf-booking-release.ts:/app/src/lib/workshop/wolf-booking-release.ts:ro" \
    -v "$(pwd)/backups:/app/backups" reymen-ai-ops-migrator ./node_modules/.bin/tsx scripts/release-wolf-booking-production.ts "$1")"
  if [ "$network" != proxy-net ]; then docker network connect proxy-net "$release_container"; fi
  docker start -a "$release_container" || status=$?
  if [ "$status" = 0 ]; then status="$(docker inspect "$release_container" --format '{{.State.ExitCode}}')"; fi
  docker rm "$release_container" >/dev/null
  release_container=""
  return "$status"
}
echo '→ Comprobando Wolf y el botón Agendar Cita (solo lectura)...'
run_release preview
stamp="$(date +%Y%m%d-%H%M%S)-$$"
backup="backups/antes-de-citas-wolf-$stamp.dump"
docker exec "$database" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup"
[ -s "$backup" ] || { echo 'Respaldo vacío; no se activó nada.'; exit 1; }
cp -p docker/docker-compose.wolf-production.yml "backups/antes-de-citas-wolf-$stamp.json"
run_release prepare > "$release_prepared"
python3 - "$release_prepared" <<'PY'
import json,os,re,stat,sys,tempfile
from pathlib import Path
result=json.loads(Path(sys.argv[1]).read_text());path=Path('docker/docker-compose.wolf-production.yml')
if any(not re.fullmatch(r'[a-z0-9]{10,40}',result.get(k,'')) for k in ('organizationId','serviceId')):raise SystemExit('Configuración de recepción inválida')
config=json.loads(path.read_text());env=config['services']['app']['environment']
if env.get('WORKSHOP_WOLF_ORG_ID')!=result['organizationId']:raise SystemExit('La organización del sitio no coincide con producción')
env.update(WORKSHOP_WOLF_BOOKING_ENABLED='true',WORKSHOP_WOLF_ARRIVAL_SERVICE_ID=result['serviceId'])
original=path.stat();fd,temporary=tempfile.mkstemp(prefix='.wolf-booking-',dir=path.parent)
try:
    with os.fdopen(fd,'w') as output:json.dump(config,output,indent=2);output.write('\n')
    os.chown(temporary,original.st_uid,original.st_gid);os.chmod(temporary,stat.S_IMODE(original.st_mode));os.replace(temporary,path)
finally:
    if os.path.exists(temporary):os.unlink(temporary)
PY
bash deploy/configure-wolf-production.sh
echo '→ Verificando la reserva pública y conectando SmartCard...'
run_release connect
echo "✓ Citas Wolf y SmartCard conectadas. Respaldo: $backup"
echo 'Destino: https://tallerwolf.com/agendar.html?source=smartcard'
