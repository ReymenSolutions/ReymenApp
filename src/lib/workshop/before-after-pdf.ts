import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import sharp from "sharp";

export type BeforeAfterPhase = "RECEPCION" | "PROCESO" | "ENTREGA";
export type BeforeAfterInput = {
  brand: { name: string; tagline?: string; logoPng?: Buffer | null };
  folio: string;
  service: string;
  vehicle: { marca: string | null; modelo: string | null; anio: number | null; placas: string | null };
  date: Date;
  timezone: string;
  lang: "es" | "en";
  photos: { phase: BeforeAfterPhase; caption: string; bytes: Uint8Array }[];
};

export const BEFORE_AFTER_MAX_PHOTOS = 8;
export const BEFORE_AFTER_MAX_CAPTION = 160;

const W = 595, H = 842, M = 42;
const RED = rgb(0.78, 0.12, 0.15), BLACK = rgb(0.09, 0.1, 0.12), GRAY = rgb(0.38, 0.4, 0.43), LINE = rgb(0.84, 0.85, 0.86);
const GREEN = rgb(0.06, 0.5, 0.27);
const ORDER: Record<BeforeAfterPhase, number> = { RECEPCION: 0, PROCESO: 1, ENTREGA: 2 };

const LABELS = {
  es: { title: "ANTES Y DESPUÉS", vehicle: "Vehículo", plates: "Placas", service: "Servicio", date: "Fecha", RECEPCION: "ANTES", PROCESO: "PROCESO", ENTREGA: "DESPUÉS", footer: "Fotos del trabajo realizado, compartidas con el cliente." },
  en: { title: "BEFORE & AFTER", vehicle: "Vehicle", plates: "Plates", service: "Service", date: "Date", RECEPCION: "BEFORE", PROCESO: "IN PROGRESS", ENTREGA: "AFTER", footer: "Photos of the work performed, shared with the customer." },
} as const;

/**
 * Documento para compartir con el cliente. Solo recibe datos visibles para él (sin costos ni teléfono)
 * y las fotos que el taller eligió. Se genera al momento y no se guarda: las fotos originales siguen privadas.
 */
export async function buildBeforeAfterPdf(input: BeforeAfterInput): Promise<Uint8Array> {
  if (!input.photos.length || input.photos.length > BEFORE_AFTER_MAX_PHOTOS) throw new Error("Invalid photo count");
  const t = LABELS[input.lang];
  const doc = await PDFDocument.create();
  doc.setTitle(`${input.folio} · ${t.title}`);
  doc.setAuthor(input.brand.name);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = input.brand.logoPng ? await doc.embedPng(new Uint8Array(input.brand.logoPng)) : null;

  const safe = (value: unknown) => Array.from(String(value ?? "").replace(/[\x00-\x1f\x7f]/g, " ")).map((c) => {
    try { regular.encodeText(c); return c; } catch { return "?"; }
  }).join("").trim();
  const fit = (text: unknown, font: PDFFont, size: number, max: number) => {
    let v = safe(text);
    while (v && font.widthOfTextAtSize(v, size) > max) v = v.slice(0, -1);
    return v;
  };
  const wrap = (text: string, font: PDFFont, size: number, max: number, maxLines: number) => {
    const words = safe(text).split(/\s+/).filter(Boolean), lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(cand, size) <= max) { cur = cand; continue; }
      if (cur) lines.push(cur);
      cur = fit(w, font, size, max);
      if (lines.length >= maxLines) break;
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    return lines.slice(0, maxLines);
  };
  const draw = (page: PDFPage, text: unknown, x: number, y: number, size: number, font = regular, color = BLACK, max = W - x - M) =>
    page.drawText(fit(text, font, size, max), { x, y, size, font, color });

  const vehicle = [input.vehicle.marca, input.vehicle.modelo, input.vehicle.anio].filter(Boolean).join(" ") || "—";
  const dateText = input.date.toLocaleDateString(input.lang === "es" ? "es-MX" : "en-US", { timeZone: input.timezone, day: "numeric", month: "long", year: "numeric" });

  function header(page: PDFPage): number {
    let x = M;
    if (logo) { page.drawImage(logo, { x: M, y: 748, width: 70, height: 70 * (logo.height / logo.width) }); x = M + 84; }
    draw(page, input.brand.name.toUpperCase(), x, 792, 17, bold, BLACK, 300);
    if (input.brand.tagline) draw(page, input.brand.tagline.toUpperCase(), x, 775, 7.5, bold, RED, 300);
    draw(page, t.title, 400, 795, 10, bold, RED, 153);
    draw(page, input.folio, 400, 777, 12, bold, BLACK, 153);
    page.drawLine({ start: { x: M, y: 735 }, end: { x: W - M, y: 735 }, thickness: 2, color: RED });
    return 735;
  }
  function footer(page: PDFPage, n: number, total: number) {
    page.drawLine({ start: { x: M, y: 45 }, end: { x: W - M, y: 45 }, thickness: 0.6, color: LINE });
    draw(page, t.footer, M, 30, 7.5, regular, GRAY, 420);
    draw(page, `${n} / ${total}`, W - M - 30, 30, 7.5, regular, GRAY, 30);
  }

  const photos = [...input.photos].sort((a, b) => ORDER[a.phase] - ORDER[b.phase]);
  const prepared = await Promise.all(photos.map(async (p) => ({
    ...p,
    jpg: await sharp(p.bytes, { limitInputPixels: 25_000_000 }).rotate().resize({ width: 1100, height: 1100, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer(),
  })));

  const pages: PDFPage[] = [];
  let page = doc.addPage([W, H]); pages.push(page);
  let y = header(page) - 22;
  // Datos del trabajo.
  const cols: [string, string][] = [[t.vehicle, vehicle], [t.plates, input.vehicle.placas || "—"], [t.service, input.service], [t.date, dateText]];
  cols.forEach(([k, v], i) => {
    const cx = M + (i % 2) * 256, cy = y - Math.floor(i / 2) * 34;
    draw(page, k.toUpperCase(), cx, cy, 7, bold, GRAY, 240);
    draw(page, v, cx, cy - 13, 10.5, bold, BLACK, 245);
  });
  y -= 82;

  const cellW = (W - 2 * M - 16) / 2, imgH = 190, cellH = imgH + 44;
  for (let i = 0; i < prepared.length; i++) {
    const col = i % 2;
    if (col === 0 && y - cellH < 60) { page = doc.addPage([W, H]); pages.push(page); y = header(page) - 20; }
    const p = prepared[i];
    const img = await doc.embedJpg(new Uint8Array(p.jpg));
    const scale = Math.min(cellW / img.width, imgH / img.height);
    const iw = img.width * scale, ih = img.height * scale;
    const cx = M + col * (cellW + 16), top = y;
    page.drawRectangle({ x: cx, y: top - imgH, width: cellW, height: imgH, color: rgb(0.06, 0.06, 0.07) });
    page.drawImage(img, { x: cx + (cellW - iw) / 2, y: top - imgH + (imgH - ih) / 2, width: iw, height: ih });
    const label = t[p.phase];
    const lw = bold.widthOfTextAtSize(label, 8) + 14;
    page.drawRectangle({ x: cx + 8, y: top - 24, width: lw, height: 16, color: p.phase === "ENTREGA" ? GREEN : p.phase === "RECEPCION" ? RED : GRAY });
    page.drawText(label, { x: cx + 15, y: top - 19, size: 8, font: bold, color: rgb(1, 1, 1) });
    wrap(p.caption, regular, 8.5, cellW, 2).forEach((line, li) => page.drawText(line, { x: cx, y: top - imgH - 14 - li * 11, size: 8.5, font: regular, color: BLACK }));
    if (col === 1 || i === prepared.length - 1) y -= cellH;
  }
  pages.forEach((pg, i) => footer(pg, i + 1, pages.length));
  return doc.save();
}
