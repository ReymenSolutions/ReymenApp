import { isIP } from "node:net";

/**
 * Cubeta del visitante para el límite. IPv6 se agrupa por /64: una conexión doméstica recibe
 * millones de direcciones y rotarlas esquivaría un límite por dirección exacta.
 */
export function visitorBucket(ip: string | null): string {
  if (!ip) return "unknown";
  const kind = isIP(ip);
  if (kind === 4) return ip;
  if (kind !== 6) return "unknown";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  const prefix = full.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
  return prefix + "::/64";
}
