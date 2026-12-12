#!/usr/bin/env bash
# sudo bash /home/emilianorm/reymen-ai-ops-preview/deploy/configure-wolf-production.sh
# Only the confirmed Wolf production host and container names are supported.
set -euo pipefail
cd "$(dirname "$0")/.."
[ "$(id -u)" = 0 ] || { echo 'Ejecuta con sudo bash.'; exit 1; }
[ "$(git -c safe.directory="$(pwd)" rev-parse --abbrev-ref HEAD)" = main ] || { echo 'Requiere main de producción.'; exit 1; }
base=docker/docker-compose.preview.yml
overlay=docker/docker-compose.wolf-production.yml
[ -f "$base" ] && [ -f sites/taller-wolf/v8/index.html ] || { echo 'Falta compose local o sitio v8.'; exit 1; }
expected_ip="$(getent ahostsv4 app.reymen.mx 2>/dev/null | awk 'NR==1{print $1}' || true)"
domain_ip="$(getent ahostsv4 tallerwolf.com 2>/dev/null | awk 'NR==1{print $1}' || true)"
[ -n "$expected_ip" ] && [ "$expected_ip" = "$domain_ip" ] || { echo 'DNS: tallerwolf.com debe apuntar a la misma IPv4 que app.reymen.mx.'; exit 1; }
# Validate tenant directly in PRODUCTION; never read an organization ID from TEST.
organization_id="$(docker exec reymen-ai-ops-preview node -e '
const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();
p.organization.findUnique({where:{slug:"taller-wolf"},select:{id:true,isActive:true,modules:{where:{module:"WORKSHOP",status:"ACTIVE"},select:{id:true}}}})
.then(o=>{if(!o?.isActive||!o.modules.length)throw Error("Activa Workshop para Wolf en producción");process.stdout.write(o.id)})
.catch(()=>{console.error("No se encontró Wolf activo con Workshop en producción");process.exitCode=1}).finally(()=>p.$disconnect());')"
[[ "$organization_id" =~ ^[a-z0-9]{10,40}$ ]] || { echo 'ID de producción inválido.'; exit 1; }
docker inspect reymen-ai-ops-preview --format '{{with index .NetworkSettings.Networks "proxy-net"}}{{.IPAddress}}{{end}}' | grep -Eq '^([0-9]+\.){3}[0-9]+$' || { echo 'App de producción no está en proxy-net.'; exit 1; }
proxies=()
while IFS= read -r id; do
  [ -n "$id" ] || continue
  read -r image ip < <(docker inspect --format '{{.Config.Image}} {{with index .NetworkSettings.Networks "proxy-net"}}{{.IPAddress}}{{end}}' "$id") || continue
  case "$image" in
    nginxproxy/nginx-proxy|nginxproxy/nginx-proxy:*|nginxproxy/nginx-proxy@*|jwilder/nginx-proxy|jwilder/nginx-proxy:*|jwilder/nginx-proxy@*)
      if [[ "$ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then proxies+=("$ip"); fi ;;
  esac
done < <(docker network inspect proxy-net --format '{{range $id,$entry := .Containers}}{{println $id}}{{end}}')
[ "${#proxies[@]}" = 1 ] || { echo 'No se identificó un único nginx-proxy confiable; no se modificó configuración.'; exit 1; }
# Check the exact production config against the running production upstream before changing App.
docker run --rm --network proxy-net -e WOLF_TRUSTED_PROXY_IPV4="${proxies[0]}" -v "$(pwd)/docker/nginx.wolf-production.conf:/etc/nginx/templates/default.conf.template:ro" -v "$(pwd)/sites/taller-wolf/v8:/usr/share/nginx/html:ro" nginx:alpine nginx -t
if ! docker run --rm --user nginx -v "$(pwd)/sites/taller-wolf/v8:/usr/share/nginx/html:ro" nginx:alpine sh -c 'test -r /usr/share/nginx/html/index.html'; then
  echo 'Nginx no puede leer los archivos públicos v8; revisa sus permisos antes de publicar.'
  exit 1
fi
hosts=tallerwolf.com
www_ip="$(getent ahostsv4 www.tallerwolf.com 2>/dev/null | awk 'NR==1{print $1}' || true)"
if [ "$www_ip" = "$expected_ip" ]; then if ! docker run --rm --user nginx -v "$(pwd)/sites/taller-wolf/v8:/usr/share/nginx/html:ro" nginx:alpine sh -c 'test -r /usr/share/nginx/html/index.html'; then
  echo 'Nginx no puede leer los archivos públicos v8; revisa sus permisos antes de publicar.'
  exit 1
fi
hosts=tallerwolf.com,www.tallerwolf.com; fi
umask 077
mkdir -p backups
if [ -f "$overlay" ]; then cp -p "$overlay" "backups/wolf-compose-$(date +%Y%m%d-%H%M%S).yml"; fi
candidate="$(mktemp docker/.wolf-production.XXXXXX)"
trap 'if [ -n "${candidate:-}" ]; then rm -f "$candidate"; fi' EXIT
python3 deploy/render-wolf-production.py "$(pwd)" "$organization_id" "$hosts" "${proxies[0]}" "$candidate"
docker compose -f "$base" -f "$candidate" config --quiet
mv "$candidate" "$overlay"
candidate=""
compose() { docker compose -f "$base" -f "$overlay" "$@"; }
compose config --quiet
compose up -d --no-deps --no-build app
healthy=false
for _ in $(seq 1 24); do
  health="$(docker exec reymen-ai-ops-preview wget -qO- http://127.0.0.1:3000/api/health 2>/dev/null || true)"
  if [[ "$health" == *'"status":"ok"'* ]]; then healthy=true; break; fi
  sleep 5
done
[ "$healthy" = true ] || { echo 'App no respondió sana; no se lanzó el sitio. Revisa logs de producción.'; exit 1; }
compose up -d --no-deps --no-build --force-recreate wolf-public
docker exec reymen-wolf-site nginx -t
docker exec reymen-wolf-site wget -q -O /dev/null http://127.0.0.1/index.html
echo '✓ Sitio Wolf sirviendo v8 con formulario dirigido a producción.'
echo 'Abre https://tallerwolf.com. El certificado del proxy puede tardar unos minutos.'
