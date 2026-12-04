#!/usr/bin/env bash
# Arrival booking TEST only. Uses confirmed hours and 30-minute arrival windows.
source "$(dirname "$0")/common.sh"
need_env
build_tools
service_id="$(tools reymen-test-tools npx tsx scripts/configure-wolf-arrival-test.ts)"
[[ "$service_id" =~ ^[a-z0-9]{10,40}$ ]] || { echo 'No se pudo identificar el servicio de recepción.'; exit 1; }
python3 - "$service_id" <<'PY'
import os,stat,sys,tempfile
from pathlib import Path
path=Path('.env.test')
if path.is_symlink(): raise SystemExit('No se acepta .env.test como enlace')
values={'WORKSHOP_WOLF_BOOKING_ENABLED':'true','WORKSHOP_WOLF_ARRIVAL_SERVICE_ID':sys.argv[1]}
lines=[line for line in path.read_text().splitlines() if line.split('=',1)[0] not in values]
lines.extend(f'{k}={v}' for k,v in values.items())
original=path.stat();fd,temporary=tempfile.mkstemp(prefix='.env.test.arrival-',dir='.')
try:
    with os.fdopen(fd,'w') as output:output.write('\n'.join(lines)+'\n')
    os.chown(temporary,original.st_uid,original.st_gid);os.chmod(temporary,stat.S_IMODE(original.st_mode));os.replace(temporary,path)
finally:
    if os.path.exists(temporary):os.unlink(temporary)
PY
tcompose up -d app
wait_healthy
bash deploy/test/refresh-wolf-site.sh
echo "✓ Prueba: https://$(envval TEST_WOLF_DOMAIN)/agendar.html"
echo 'Citas de llegada cada 30 minutos; atención y reparación se acuerdan en el taller.'
