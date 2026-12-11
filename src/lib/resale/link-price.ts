// Solo servidor. Lee el precio de la página de un producto que la usuaria pegó (una sola página, a petición suya),
// para no pedirle que lo copie a mano. No es scraping masivo ni recorre sitios: descarga esa URL, busca el precio
// publicado en los datos estructurados (JSON-LD de schema.org, metas de producto) y lo devuelve para que ella lo
// CONFIRME. Nunca se guarda solo. Protegido contra SSRF: solo https, sin IPs privadas, tope de tamaño y tiempo.

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type LinkPrice = { price: number; currency: string | null; title: string | null; host: string };
export type LinkPriceError = "URL_INVALIDA" | "SITIO_NO_PERMITIDO" | "NO_RESPONDE" | "SIN_PRECIO";

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v === "::1" || v === "::") return true;
  if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb")) return true;
  if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
  return false;
}

async function assertPublicHost(url: URL): Promise<void> {
  if (url.protocol !== "https:") throw new Error("URL_INVALIDA");
  if (url.username || url.password || (url.port && url.port !== "443")) throw new Error("SITIO_NO_PERMITIDO");
  const host = url.hostname;
  if (!host.includes(".") || host.endsWith(".local") || host.endsWith(".internal") || host === "localhost") throw new Error("SITIO_NO_PERMITIDO");
  if (isIP(host)) throw new Error("SITIO_NO_PERMITIDO");
  const addrs = await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("SITIO_NO_PERMITIDO");
}

async function fetchHtml(raw: string): Promise<{ html: string; host: string }> {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new Error("URL_INVALIDA"); }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicHost(url);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; ReymenPriceCheck/1.0)", Accept: "text/html,application/xhtml+xml", "Accept-Language": "es-MX,es;q=0.9" },
      });
    } catch { clearTimeout(timer); throw new Error("NO_RESPONDE"); }
    if (res.status >= 300 && res.status < 400) {
      clearTimeout(timer);
      const loc = res.headers.get("location");
      if (!loc) throw new Error("NO_RESPONDE");
      url = new URL(loc, url);
      continue;
    }
    if (!res.ok || !res.body) { clearTimeout(timer); throw new Error("NO_RESPONDE"); }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) { await reader.cancel(); break; }
        chunks.push(value);
      }
    } catch { throw new Error("NO_RESPONDE"); }
    finally { clearTimeout(timer); }
    return { html: Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8"), host: url.hostname };
  }
  throw new Error("NO_RESPONDE");
}

const toNumber = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const clean = v.replace(/[^\d.,]/g, "");
    // «3,450.00» → 3450 ; «3.450,00» → 3450 ; «3450» → 3450
    const normalized = /,\d{2}$/.test(clean) && clean.includes(".") ? clean.replace(/\./g, "").replace(",", ".") : clean.replace(/,/g, "");
    const n = Number(normalized);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
};

type Found = { price: number; currency: string | null; title: string | null };

function fromJsonLd(node: unknown, out: Found[]): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((n) => fromJsonLd(n, out)); return; }
  const o = node as Record<string, unknown>;
  if (o["@graph"]) fromJsonLd(o["@graph"], out);
  const type = o["@type"];
  const isProduct = type === "Product" || (Array.isArray(type) && type.includes("Product"));
  if (isProduct && o.offers) {
    const offers = Array.isArray(o.offers) ? o.offers : [o.offers];
    for (const off of offers as Record<string, unknown>[]) {
      const spec = off.priceSpecification as Record<string, unknown> | undefined;
      const price = toNumber(off.price) ?? toNumber(off.lowPrice) ?? toNumber(spec?.price);
      if (price) out.push({ price, currency: (off.priceCurrency as string) ?? (spec?.priceCurrency as string) ?? null, title: typeof o.name === "string" ? o.name : null });
    }
  }
}

/** Extrae el precio publicado de un HTML (función pura, probada con ejemplos). */
export function extractPriceFromHtml(html: string): Found | null {
  const found: Found[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { fromJsonLd(JSON.parse(m[1].trim()), found); } catch { /* JSON-LD mal formado: se ignora */ }
  }
  if (found.length) return found.sort((a, b) => a.price - b.price)[0];
  const meta = (prop: string) => html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${prop}["'][^>]*content=["']([^"']+)["']`, "i"))?.[1]
    ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name|itemprop)=["']${prop}["']`, "i"))?.[1];
  const title = meta("og:title") ?? null;
  const p = toNumber(meta("product:price:amount") ?? meta("og:price:amount") ?? meta("price"));
  if (p) return { price: p, currency: meta("product:price:currency") ?? meta("og:price:currency") ?? meta("priceCurrency") ?? null, title };
  const itemprop = html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const ip = toNumber(itemprop);
  if (ip) return { price: ip, currency: null, title };
  return null;
}

export async function readPriceFromLink(raw: string): Promise<{ ok: true; result: LinkPrice } | { ok: false; error: LinkPriceError }> {
  try {
    const { html, host } = await fetchHtml(raw);
    const found = extractPriceFromHtml(html);
    if (!found) return { ok: false, error: "SIN_PRECIO" };
    return { ok: true, result: { ...found, title: found.title?.slice(0, 160) ?? null, host } };
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    return { ok: false, error: (["URL_INVALIDA", "SITIO_NO_PERMITIDO", "NO_RESPONDE"].includes(code) ? code : "NO_RESPONDE") as LinkPriceError };
  }
}
