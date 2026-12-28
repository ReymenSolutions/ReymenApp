import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildBeforeAfterPdf } from "./before-after-pdf";

const photo = (r: number, g: number, b: number, w = 1600, h = 1200) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).jpeg().toBuffer();

const base = {
  brand: { name: "Taller Demo", tagline: "Servicio automotriz" },
  folio: "OT-2026-0001", service: "Frenos delanteros",
  vehicle: { marca: "Nissan", modelo: "Versa", anio: 2019, placas: "ABC-123-D" },
  date: new Date("2026-12-03T18:00:00Z"), timezone: "America/Monterrey",
};

describe("PDF antes y después", () => {
  it("ordena antes → después y pagina cuando hay muchas fotos", async () => {
    const photos = await Promise.all(Array.from({ length: 8 }, (_, i) => photo(30 * i, 80, 120).then((bytes) => ({ phase: (i % 2 ? "ENTREGA" : "RECEPCION") as "ENTREGA" | "RECEPCION", caption: `Foto ${i + 1} con una descripción larga para revisar el corte en dos líneas del texto del documento`, bytes }))));
    const bytes = await buildBeforeAfterPdf({ ...base, lang: "es", photos });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getTitle()).toContain("ANTES Y DESPUÉS");
  });

  it("rechaza cero o más de 8 fotos", async () => {
    await expect(buildBeforeAfterPdf({ ...base, lang: "en", photos: [] })).rejects.toThrow();
    const p = await photo(0, 0, 0, 20, 20);
    await expect(buildBeforeAfterPdf({ ...base, lang: "en", photos: Array.from({ length: 9 }, () => ({ phase: "PROCESO" as const, caption: "", bytes: p })) })).rejects.toThrow();
  });

  it("acepta fotos verticales y caracteres fuera de la fuente", async () => {
    const bytes = await buildBeforeAfterPdf({ ...base, lang: "en", photos: [{ phase: "PROCESO", caption: "Cambio de balatas 🔧 listo", bytes: await photo(200, 10, 10, 900, 1600) }] });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
