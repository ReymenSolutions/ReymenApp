"use client";

/**
 * Reduce una foto en el propio celular antes de subirla: lado mayor de 1600 px, JPEG y menos de ~900 KB.
 * Las fotos del iPhone pesan varios MB (y pueden venir en HEIC); el proxy del servidor rechaza cuerpos
 * grandes antes de llegar a la app. Si el navegador no puede decodificarla, se sube la original.
 */
const MAX_SIDE = 1600;
const TARGET_BYTES = 900 * 1024;

async function decode(file: File): Promise<{ draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { width: bmp.width, height: bmp.height, draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h) };
    } catch { /* se intenta con <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode"));
      el.src = url;
    });
    return { width: img.naturalWidth, height: img.naturalHeight, draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h) };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  }
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

export async function compressImage(file: File): Promise<File> {
  try {
    const src = await decode(file);
    let scale = Math.min(1, MAX_SIDE / Math.max(src.width, src.height));
    for (let attempt = 0; attempt < 4; attempt++) {
      const w = Math.max(1, Math.round(src.width * scale));
      const h = Math.max(1, Math.round(src.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      src.draw(ctx, w, h);
      const blob = await toBlob(canvas, attempt === 0 ? 0.82 : 0.72);
      if (blob && blob.size <= TARGET_BYTES) return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
      scale *= 0.8;
    }
    return file;
  } catch {
    return file;
  }
}

/** Mensaje entendible según la respuesta del servidor al subir una foto. */
export function photoErrorMessage(err: unknown, lang: "es" | "en"): string {
  const code = err instanceof Error ? err.message : "";
  const es = lang === "es";
  if (code === "photo_too_large") return es ? "La foto es muy pesada. Intenta con otra." : "The photo is too large. Try another one.";
  if (code === "photo_limit") return es ? "Máximo 8 fotos por producto." : "Maximum 8 photos per product.";
  if (code === "photo_forbidden") return es ? "El servidor no aceptó la foto (sesión o permiso). Recarga la página y reintenta." : "The server didn't accept the photo (session or permission). Reload the page and retry.";
  if (code === "photo_unsupported") return es ? "Ese formato de foto no se pudo leer. Intenta con otra." : "That photo format couldn't be read. Try another one.";
  return es ? "No se pudo subir la foto. Intenta de nuevo." : "Couldn't upload the photo. Try again.";
}
