import sharp from "sharp";

function imageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 12 && Buffer.from(bytes.subarray(0, 4)).toString() === "RIFF" && Buffer.from(bytes.subarray(8, 12)).toString() === "WEBP") return "image/webp";
  // HEIC/HEIF (iPhone): ftyp + marca heic/heix/mif1. sharp lo decodifica si libvips trae soporte; si no, 400.
  if (bytes.length >= 12 && Buffer.from(bytes.subarray(4, 8)).toString() === "ftyp" && /^(heic|heix|mif1|msf1|hevc)$/.test(Buffer.from(bytes.subarray(8, 12)).toString())) return "image/heic";
  return null;
}

export async function normalizeResalePhoto(bytes: Uint8Array) {
  if (!imageMime(bytes)) return null;
  try {
    return await sharp(bytes, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    return null;
  }
}
