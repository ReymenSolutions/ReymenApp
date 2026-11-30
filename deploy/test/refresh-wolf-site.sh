#!/usr/bin/env bash
# Recarga la web privada después de actualizar TEST, con la misma contraseña.
source "$(dirname "$0")/common.sh"
need_env

if [ ! -f .wolf-site.htpasswd ] || [ "$(envval WORKSHOP_WOLF_LANDING_ENABLED)" != true ]; then
  echo "· Taller Wolf no está configurado en TEST."
  exit 0
fi

# Solo se confía en la IP de un proxy de entrada conocido de la red Docker.
# Ninguna cabecera de la petición puede elegir el proxy de confianza.
proxies=()
while IFS= read -r id; do
  [ -n "$id" ] || continue
  read -r image ip < <(sudo docker inspect --format '{{.Config.Image}} {{with index .NetworkSettings.Networks "proxy-net"}}{{.IPAddress}}{{end}}' "$id") || continue
  case "$image" in
    nginxproxy/nginx-proxy|nginxproxy/nginx-proxy:*|nginxproxy/nginx-proxy@*|jwilder/nginx-proxy|jwilder/nginx-proxy:*|jwilder/nginx-proxy@*)
      if [[ "$ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then proxies+=("$ip"); fi ;;
  esac
done < <(sudo docker network inspect proxy-net --format '{{range $id, $entry := .Containers}}{{println $id}}{{end}}')
if [ "${#proxies[@]}" -ne 1 ]; then
  echo "✗ Se necesita identificar un único nginx-proxy en proxy-net. El sitio actual sigue activo." >&2
  exit 1
fi

sudo env WOLF_TRUSTED_PROXY_IPV4="${proxies[0]}" docker compose --env-file .env.test -f "$COMPOSE_FILE_TEST" up -d --no-deps --force-recreate wolf-site
sudo docker exec reymen-test-wolf-site nginx -t
echo "✓ Web privada de Taller Wolf actualizada: https://$(envval TEST_WOLF_DOMAIN)"
