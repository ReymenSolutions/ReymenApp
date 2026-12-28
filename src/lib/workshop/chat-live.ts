import { prisma } from "@/lib/prisma";
import { dayKeyFromString, localDateString } from "@/lib/business-day";
import { WOLF_PUBLIC_ADDRESS, WOLF_PUBLIC_PHONE, spacedPhone, weeklyHours, workshopBusiness, workshopClosedDays } from "./business";
import { CHAT_CATALOG, SITE_SERVICES, catalogText } from "./chat-catalog";
import { mxn } from "./format";

// Respuestas del chat que dependen de lo que el taller tiene guardado hoy: festivos, horario, dirección y precios. La IA
// sigue sin redactar: elige el tema y el servidor arma el texto con la misma configuración que usan las citas y los PDF.

type Lang = "es" | "en";
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MONTHS_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = [...MONTHS_ES, ...MONTHS_EN].join("|");
const NAMED: [RegExp, string][] = [[/\b(nochebuena|christmas eve)\b/, "12-24"], [/\b(navidad|christmas|xmas)\b/, "12-25"], [/\b(fin de ano|new year'?s eve)\b/, "12-31"], [/\b(ano nuevo|new year\w*)\b/, "01-01"]];

/** El día concreto por el que preguntan, visto desde `today`. Null = no nombra un día que se pueda ubicar en el calendario. */
export function askedDay(message: string, today: string): string | null {
  const text = plain(message);
  const shift = (days: number) => { const day = dayKeyFromString(today); day.setUTCDate(day.getUTCDate() + days); return day.toISOString().slice(0, 10); };
  const next = (monthDay: string, year?: string) => {
    const day = `${year ?? today.slice(0, 4)}-${monthDay}`;
    const date = new Date(`${day}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
    return !year && day < today ? `${Number(today.slice(0, 4)) + 1}-${monthDay}` : day;
  };
  const dated = new RegExp(`\\b(\\d{1,2}|primero)(?:ro|o|st|nd|rd|th)?(?: de| of)? (${MONTH})(?:(?: de| del|,)? (20\\d{2}))?\\b`).exec(text);
  const reversed = dated ? null : new RegExp(`\\b(${MONTH}) (\\d{1,2}|primero)(?:st|nd|rd|th)?(?:,? (20\\d{2}))?\\b`).exec(text);
  if (dated || reversed) {
    const [number, month, year] = dated ? [dated[1], dated[2], dated[3]] : [reversed![2], reversed![1], reversed![3]];
    const index = MONTHS_ES.includes(month) ? MONTHS_ES.indexOf(month) : MONTHS_EN.indexOf(month);
    return next(`${String(index + 1).padStart(2, "0")}-${(number === "primero" ? "1" : number).padStart(2, "0")}`, year);
  }
  for (const [rule, monthDay] of NAMED) if (rule.test(text)) return next(monthDay);
  if (/\bpasado manana\b/.test(text)) return shift(2);
  if (/(?<!\bla )\bmanana\b|\btomorrow\b/.test(text)) return shift(1);
  if (/\b(hoy|ahorita|ahora|en este momento|today|tonight|now|currently)\b/.test(text)) return today;
  return null;
}

/** ¿Abren ese día? Con el horario semanal y los días cerrados que ya usan las citas. Null = no hay horario guardado. */
async function dayText(organizationId: string, message: string, lang: Lang, now: Date): Promise<string | null> {
  const [org, rules, closed] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } }),
    prisma.availabilityRule.findMany({ where: { organizationId, isActive: true }, select: { dayOfWeek: true, startMinute: true, endMinute: true } }),
    workshopClosedDays(prisma, organizationId, now),
  ]);
  const week = weeklyHours(rules, lang);
  if (!week) return null;
  const es = lang === "es", today = localDateString(now, org.timezone), day = askedDay(message, today);
  const name = (value: string) => new Date(`${value}T12:00:00Z`).toLocaleDateString(es ? "es-MX" : "en-US", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).replace(es ? "," : /$/, "");
  const usual = es ? `Nuestro horario normal: ${week}.` : `Our regular hours: ${week}.`;
  if (!day) {
    const upcoming = closed.filter((value) => value >= today).slice(0, 4).map(name).join("; ");
    return `${upcoming ? (es ? `Próximos días cerrados: ${upcoming}. ` : `Upcoming closed days: ${upcoming}. `) : ""}${usual}`;
  }
  const label = day === today ? (es ? `Hoy, ${name(day)},` : `Today, ${name(day)},`) : es ? `El ${name(day)}` : `On ${name(day)}`;
  const hours = closed.includes(day) ? null : weeklyHours(rules.filter((rule) => rule.dayOfWeek === dayKeyFromString(day).getUTCDay()), lang, true);
  return hours ? (es ? `${label} sí abrimos: ${hours}.` : `${label} we are open: ${hours}.`) : es ? `${label} estamos cerrados. ${usual}` : `${label} we are closed. ${usual}`;
}

const ASKS_PRICE = /\b(cuanto|precio|cuesta|costo|cobran|vale|sale|price|cost|how much|charge)/;
const words = (text: string) => plain(text).replace(/[^a-z0-9]+/g, " ").trim();

/** Precio del catálogo de Talleres para un servicio del sitio. Sin precio guardado se dice que se cotiza; nunca se inventa. */
async function priceText(organizationId: string, serviceId: string, lang: Lang): Promise<string | null> {
  const site = SITE_SERVICES.find(([id]) => id === serviceId);
  if (!site) return null;
  const wanted = words(site[1]);
  const rows = await prisma.workshopService.findMany({ where: { organizationId, active: true }, select: { nameEs: true, precioVentaNeto: true }, orderBy: { nameEs: "asc" } });
  const row = rows.find((s) => words(s.nameEs) === wanted) ?? rows.find((s) => words(s.nameEs).startsWith(wanted) || (words(s.nameEs).includes(" ") && wanted.startsWith(words(s.nameEs))));
  const price = row?.precioVentaNeto == null ? null : mxn(row.precioVentaNeto);
  if (lang === "en") return price ? `${site[3]}: list price ${price} plus VAT. The final total depends on your vehicle and is confirmed in your quote. ${QUOTE.en}` : `${site[3]}: we quote it for your vehicle, so I can’t give you a price here. ${QUOTE.en}`;
  return price ? `${site[1]}: precio de lista ${price} más IVA. El total depende de tu vehículo y se confirma en tu cotización. ${QUOTE.es}` : `${site[1]}: se cotiza según tu vehículo, por eso no te doy un precio por aquí. ${QUOTE.es}`;
}
const QUOTE = { es: "Pídela en «Cotizar»; tú la apruebas por escrito antes de iniciar.", en: "Request it under “Get a quote”; you approve it in writing before we start." };

/** Texto y tema de la respuesta elegida. Null = el taller no tiene guardado lo que haría falta para contestar. */
export async function liveChatText(organizationId: string, id: string, message: string, lang: Lang, now = new Date()): Promise<{ text: string; topic: string } | null> {
  if (id === "day") {
    const text = await dayText(organizationId, message, lang, now);
    return text ? { text, topic: "hours" } : null;
  }
  if (id.startsWith("service:") && ASKS_PRICE.test(plain(message))) {
    const text = await priceText(organizationId, id.slice(8), lang);
    if (text) return { text, topic: id };
  }
  if (["hours", "location", "hours_location"].includes(id)) {
    // Mientras Configuración diga lo mismo que el sitio se usa el texto aprobado; si el taller lo cambió, manda Configuración.
    const business = await workshopBusiness(organizationId, lang), es = lang === "es", published = PUBLISHED_HOURS[lang];
    const hours = !business.hours || business.hours === published ? catalogText("hours", lang) : es ? `Nuestro horario: ${business.hours}.` : `Our hours: ${business.hours}.`;
    const phone = business.phone ?? WOLF_PUBLIC_PHONE, address = (business.address ?? WOLF_PUBLIC_ADDRESS).replace(/\.?$/, ".");
    const place = (!business.address || business.address === WOLF_PUBLIC_ADDRESS) && phone === WOLF_PUBLIC_PHONE ? catalogText("location", lang)
      : es ? `Estamos en ${address} Teléfono y WhatsApp: ${spacedPhone(phone)}.` : `We are at ${address} Phone and WhatsApp: ${spacedPhone(phone)}.`;
    return { text: id === "hours" ? hours : id === "location" ? place : `${hours} ${place}`, topic: id };
  }
  return id in CHAT_CATALOG ? { text: catalogText(id, lang), topic: id } : null;
}
const PUBLISHED_HOURS = { es: "Lun a Vie 9:00 a 19:00 · Sáb 9:00 a 15:00", en: "Mon to Fri 9:00 to 19:00 · Sat 9:00 to 15:00" };
