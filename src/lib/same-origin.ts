// Solo servidor. Defensa CSRF para rutas que reciben archivos con la sesión (multipart, no server actions).

/**
 * ¿La petición viene de este mismo sitio? Detrás del proxy de TEST/producción, `request.url` trae el host
 * interno (o http en vez de https), así que comparar contra `new URL(request.url).origin` rechazaba todo con
 * 403 («No se pudo subir la foto»). Se acepta el Origin del navegador si su host coincide con el host público
 * (X-Forwarded-Host o Host), con el de la URL interna o con AUTH_URL/NEXTAUTH_URL. Sin Origin se rechaza:
 * los navegadores siempre lo mandan en un POST/DELETE con fetch.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let originHost: string;
  try {
    const u = new URL(origin);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    originHost = u.host.toLowerCase();
  } catch {
    return false;
  }
  const hosts = new Set<string>();
  const add = (h: string | null | undefined) => {
    for (const part of (h ?? "").split(",")) {
      const v = part.trim().toLowerCase();
      if (v) hosts.add(v);
    }
  };
  add(request.headers.get("x-forwarded-host"));
  add(request.headers.get("host"));
  try { add(new URL(request.url).host); } catch { /* sin URL válida */ }
  for (const env of [process.env.AUTH_URL, process.env.NEXTAUTH_URL]) {
    if (!env) continue;
    try { add(new URL(env).host); } catch { /* valor inválido */ }
  }
  return hosts.has(originHost);
}
