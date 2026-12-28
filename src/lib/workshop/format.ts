/** $1,204.00 MXN. Un importe que falta se ve como guion, nunca como $0. */
export function mxn(value: string | number | { toString(): string } | null | undefined): string {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value.toString()))) return "—";
  return `${Number(value.toString()).toLocaleString("en-US", { style: "currency", currency: "USD" })} MXN`;
}

/** «1 movimiento», «2 movimientos»: el número y su palabra en el mismo lugar. */
export const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** «Monterrey (UTC-6)»: la zona del negocio dicha como la diría una persona. */
export function zoneLabel(timezone: string, es = true, at = new Date()): string {
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "shortOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value.replace("GMT", "UTC") ?? "";
  const city = timezone === "America/Mexico_City" ? (es ? "Ciudad de México" : "Mexico City") : timezone.split("/").at(-1)!.replaceAll("_", " ");
  return offset ? `${city} (${offset})` : city;
}

/** 60 → «60 min», 150 → «2 h 30 min». Solo es el punto de partida: en la cotización se puede cambiar. */
export function durationText(minutes: number): string {
  if (minutes <= 90) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}
