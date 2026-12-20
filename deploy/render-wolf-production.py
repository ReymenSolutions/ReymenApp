"""Render a narrow Compose override without loading/copying environment secrets."""
import ipaddress
import json
import os
from pathlib import Path
import re
import sys
import tempfile

root, org_id, hosts, proxy_ip, destination = sys.argv[1:]
if not re.fullmatch(r"[a-z0-9]{10,40}", org_id):
    raise SystemExit("Invalid organization ID")
if hosts not in ("tallerwolf.com", "tallerwolf.com,www.tallerwolf.com"):
    raise SystemExit("Only Taller Wolf production hosts are allowed")
ipaddress.IPv4Address(proxy_ip)
root = Path(root).resolve()
# JSON is valid YAML and avoids shell/YAML interpolation of values and paths.
config = {
    "services": {
        "app": {"environment": {
            "WORKSHOP_WOLF_LANDING_ENABLED": "true",
            "WORKSHOP_WOLF_ORG_ID": org_id,
            "WORKSHOP_WOLF_SITE_ORIGIN": "https://tallerwolf.com",
        }},
        "wolf-public": {
            "image": "nginx:alpine", "container_name": "reymen-wolf-site",
            "environment": {"VIRTUAL_HOST": hosts, "VIRTUAL_PORT": "80", "LETSENCRYPT_HOST": hosts,
                            "WOLF_TRUSTED_PROXY_IPV4": proxy_ip},
            "volumes": [
                {"type": "bind", "source": str(root / "sites/taller-wolf/v8"), "target": "/usr/share/nginx/html", "read_only": True},
                {"type": "bind", "source": str(root / "docker/nginx.wolf-production.conf"), "target": "/etc/nginx/templates/default.conf.template", "read_only": True},
            ],
            "networks": ["proxy-net"], "restart": "unless-stopped",
        },
    },
    "networks": {"proxy-net": {"external": True, "name": "proxy-net"}},
}
# Preserve only validated Wolf settings from the existing generated overlay.
# Never copy environment files or unrelated credentials into this public-site override.
existing = root / "docker/docker-compose.wolf-production.yml"
if existing.exists():
    previous = json.loads(existing.read_text()).get("services", {}).get("app", {}).get("environment", {})
    if previous.get("WORKSHOP_WOLF_BOOKING_ENABLED") == "true":
        service_id = previous.get("WORKSHOP_WOLF_ARRIVAL_SERVICE_ID", "")
        if previous.get("WORKSHOP_WOLF_ORG_ID") != org_id or not re.fullmatch(r"[a-z0-9]{10,40}", service_id):
            raise SystemExit("Booking settings do not match the production organization")
        config["services"]["app"]["environment"].update({
            "WORKSHOP_WOLF_BOOKING_ENABLED": "true",
            "WORKSHOP_WOLF_ARRIVAL_SERVICE_ID": service_id,
        })
    # Citas del chat y avisos por WhatsApp. Un valor raro detiene el proceso: perderlo en silencio apagaría algo encendido.
    SWITCH = r"true|false"
    kept = {
        "WORKSHOP_WOLF_CHAT_BOOKING_ENABLED": SWITCH,
        "WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS": r"[0-9]{1,2}([.][0-9]{1,2})?",
        "WORKSHOP_WOLF_WHATSAPP_OWNER_ENABLED": SWITCH,
        "WORKSHOP_WOLF_WHATSAPP_DECISIONS_ENABLED": SWITCH,
        "WORKSHOP_WOLF_WHATSAPP_CUSTOMER_ENABLED": SWITCH,
        "WORKSHOP_WOLF_OWNER_WHATSAPP": r"[+]?[0-9]{10,15}",
        "WORKSHOP_WOLF_OWNER_USER_ID": r"[a-z0-9]{10,40}",
    }
    for name, pattern in kept.items():
        value = previous.get(name)
        if value in (None, ""):
            continue
        if previous.get("WORKSHOP_WOLF_ORG_ID") != org_id or not isinstance(value, str) or not re.fullmatch(pattern, value):
            raise SystemExit(f"{name} does not match the production organization or has an invalid value")
        config["services"]["app"]["environment"][name] = value

path = Path(destination)
if path.is_symlink():
    raise SystemExit("Refusing symlink configuration")
fd, temporary = tempfile.mkstemp(prefix=".wolf-production-", dir=path.parent)
try:
    with os.fdopen(fd, "w") as output:
        json.dump(config, output, indent=2)
        output.write("\n")
    os.replace(temporary, path)
finally:
    if os.path.exists(temporary):
        os.unlink(temporary)
