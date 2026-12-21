// Solo cifras o miles agrupados de tres en tres con el mismo separador.
export function parseWorkshopMileage(value: string) {
  const text = value.trim();
  if (!text) return null;
  if (!/^(?:\d+|\d{1,3}([,. ])\d{3}(?:\1\d{3})*)$/.test(text)) return undefined;
  const n = Number(text.replace(/[, .]/g,""));
  return n <= 10_000_000 ? n : undefined;
}
