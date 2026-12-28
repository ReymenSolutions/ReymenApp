/** Lo que se dice junto al botón de subir, antes de elegir el archivo. */
export const PHOTO_HINT = {
  es: "JPG, PNG, WebP o HEIC del celular. Las fotos grandes se reducen solas antes de subir.",
  en: "JPG, PNG, WebP or HEIC from a phone. Large photos are reduced automatically before uploading.",
};
/** El proxy corta los envíos de más de 1 MB: ya reducida, una foto normal queda por debajo de 900 KB. */
export const PHOTO_SEND_LIMIT = 1_000_000;

export type PhotoErrorCode =
  | "session" | "origin" | "forbidden" | "not_found" | "state" | "rate_limited" | "empty" | "too_large" | "heic" | "format" | "unreadable"
  | "order_quota" | "organization_quota" | "server";

const TEXT: Record<PhotoErrorCode, [string, string]> = {
  session: ["Tu sesión terminó. Entra de nuevo y vuelve a subir la foto.", "Your session ended. Sign in again and upload the photo."],
  origin: ["El servidor no reconoció la dirección desde la que subes la foto. Abre Reymen desde su dirección normal y, si sigue igual, avisa a soporte.", "The server did not recognize the address you are uploading from. Open Reymen from its usual address and contact support if it continues."],
  forbidden: ["Tu usuario no tiene permiso para subir fotos de esta orden. Pídelo al dueño del taller.", "Your user cannot upload photos for this order. Ask the shop owner."],
  not_found: ["No encontramos esta orden o ya no la tienes asignada. Recarga la página.", "This order was not found or is no longer assigned to you. Reload the page."],
  state: ["La orden ya cambió de etapa y no acepta esta foto. Recarga la página para ver en qué va.", "The order moved to another stage and does not accept this photo. Reload the page to see where it is."],
  rate_limited: ["Subiste muchas fotos en poco tiempo. Espera una hora y vuelve a intentar.", "You uploaded many photos in a short time. Wait an hour and try again."],
  empty: ["El archivo está vacío. Elige otra foto.", "The file is empty. Choose another photo."],
  too_large: ["La foto pesa demasiado y no se pudo reducir en este equipo. Usa una en JPG de menos de 1 MB.", "The photo is too large and could not be reduced on this device. Use a JPG under 1 MB."],
  heic: ["Este navegador no puede abrir fotos HEIC. Súbela desde Safari en el iPhone, o guárdala como JPG y vuelve a intentar.", "This browser cannot open HEIC photos. Upload it from Safari on the iPhone, or save it as JPG and try again."],
  format: ["Ese archivo no es una foto que podamos usar. Elige una en JPG, PNG o WebP.", "That file is not a photo we can use. Choose a JPG, PNG or WebP."],
  unreadable: ["La foto está dañada o incompleta. Toma otra y vuelve a subirla.", "The photo is damaged or incomplete. Take another one and upload it."],
  order_quota: ["Esta orden ya tiene 30 fotos, que es el máximo.", "This order already has 30 photos, the maximum."],
  organization_quota: ["El taller llegó a su límite de fotos guardadas. Avisa a soporte de Reymen.", "The shop reached its stored photo limit. Contact Reymen support."],
  server: ["El servidor no pudo guardar la foto. Espera un momento y vuelve a intentar.", "The server could not save the photo. Wait a moment and try again."],
};
export const photoErrorText = (code: PhotoErrorCode, es: boolean) => TEXT[code][es ? 0 : 1];

const BY_STATUS: Record<number, PhotoErrorCode> = { 401: "session", 403: "forbidden", 404: "not_found", 409: "state", 413: "too_large", 429: "rate_limited" };
/** La causa que dio el servidor. El proxy contesta HTML (413) y una sesión vencida redirige a /login: ahí manda el estado. */
export async function photoErrorCode(response: Response): Promise<PhotoErrorCode> {
  if (response.redirected) return "session";
  const body = await response.json().catch(() => null) as { error?: unknown } | null;
  const code = body?.error;
  return typeof code === "string" && Object.hasOwn(TEXT, code) ? (code as PhotoErrorCode) : BY_STATUS[response.status] ?? "server";
}

/** HEIC/HEIF: contenedor ISO con marca «ftyp» de la familia HEVC. */
export function isHeic(bytes: Uint8Array): boolean {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return bytes.length >= 12 && text(4, 8) === "ftyp" && /^(hei[cxms]|hev[cxms]|mif1|msf1)$/.test(text(8, 12));
}
export const looksHeic = (file: { name: string; type: string }) => /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);
