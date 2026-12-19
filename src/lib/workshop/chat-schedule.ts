// Horarios y citas en el chat de Taller Wolf. Módulo puro.
//
// La IA no habla de fechas, horas, espacio ni compromisos. En vez de buscar promesas (siempre habrá una frase nueva), se
// retira el tema completo: basta con que el mensaje o el borrador toquen un día, una hora, disponibilidad o un compromiso
// para entregar una respuesta fija. Bloquear de más es lo correcto; además, la ventana muestra siempre CHAT_DISCLAIMER.

/** Horario publicado del taller. Es el único que da el chat; el mismo del pie del sitio. */
export const SHOP_HOURS = {
  es: "lunes a viernes de 9:00 am a 7:00 pm y sábado de 9:00 am a 3:00 pm",
  en: "Monday to Friday from 9:00 am to 7:00 pm and Saturday from 9:00 am to 3:00 pm",
} as const;

/** Igual al aviso fijo de la ventana (herramientas/paginas-v8.js). */
export const CHAT_DISCLAIMER = {
  es: "Ninguna cita está confirmada hasta que el taller la confirme.",
  en: "No appointment is confirmed until the shop confirms it.",
} as const;

export const SCHEDULE_REPLY = {
  es: `El taller abre de ${SHOP_HOURS.es}. Por este chat no puedo revisar espacio ni agendar: pide tu cita en «Agendar cita», en el menú de este sitio. ${CHAT_DISCLAIMER.es} Si es sobre otra cosa o sobre una cita que ya pediste, toca «Hablar con una persona».`,
  en: `The shop is open ${SHOP_HOURS.en}. I can’t check availability or book in this chat: request your appointment under “Book a visit” in this site’s menu. ${CHAT_DISCLAIMER.en} If this is about something else or an appointment you already requested, tap “Talk to a person”.`,
} as const;

/** Sin acentos ni mayúsculas: «miércoles», «MIERCOLES» y «miercoles» son lo mismo. */
const normalize = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’`´]/g, "'")
    // La garantía se expresa en días y no compromete ninguna fecha.
    .replace(/\b90 (?:dias|days)\b/g, "garantia")
    .replace(/\b(?:every|each|first|last) time\b|\bcada vez\b/g, " ");

const any = (...parts: string[]) => new RegExp(`\\b(?:${parts.join("|")})\\b`);

const MONTHS = "enero|febrero|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|january|february|april|june|july|august|september|october|november|december|(?:marzo|march|may) \\d+|\\d+(?:st|nd|rd|th)? (?:de |of )?(?:marzo|march|may)";
const TEMPORAL = any(
  "hoy", "mananas?", "tardes?", "noches?", "mediodia", "medio dia", "madrugada", "temprano", "ahorita", "ahora", "al rato", "luego", "pronto", "enseguida", "proxim[oa]s?",
  "lunes", "martes", "miercoles", "jueves", "viernes", "sabados?", "domingos?", "semanas?", "dias?", "fechas?", "horas?", "horarios?", "minutos?", "ratos?",
  "(?:para|desde|hasta|de) cuando", "cuando (?:puedo|podria|puede|pueden|podrian|quiera|quieras|gustes|guste|abren|cierran|hay|me|lo|la|tienen|tendrian|seria)",
  "today", "tomorrow", "tonight", "tonite", "mornings?", "afternoons?", "evenings?", "nights?", "noon", "midday", "weekends?", "weekdays?", "weeks?", "days?", "dates?", "hours?", "minutes?", "soon", "later", "next", "now", "early", "earliest", "asap", "any ?time", "times?", "when(?:ever)? (?:can|could|do|does|are|is|should|would|may|you|i)", "whenever",
  "mon|monday|tue|tues|tuesday|wed|weds|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sunday|mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays",
  MONTHS,
  "\\d{1,2}:\\d{2}", "\\d{1,2}(?::\\d{2})? ?(?:am|pm|a\\. ?m|p\\. ?m|hrs?|h|o'?clock)", "\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?", "\\d{1,2}(?:st|nd|rd|th)",
  "(?:a|para|desde|hasta) las? (?:\\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)", "(?:at|by|around|before|after) (?:\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)",
);
const OPENING = any("abr(?:e|en|es|imos|ir|iran|o)", "abiert[oa]s?", "cierr\\w*", "cerrad[oa]s?", "cerramos", "open(?:s|ed|ing|ings)?", "clos(?:e|es|ed|ing)");
const AVAILABILITY = any(
  "citas?", "agend\\w*", "reserv\\w*", "apart(?!e\\b)\\w*", "confirm\\w*", "program\\w*", "disponib\\w*", "espacios?", "lugar(?:es)?", "cupos?", "huecos?", "campo", "turnos?", "chance", "visitas?",
  "appointments?", "book(?:s|ed|ing|ings)?", "(?:re)?schedul\\w*", "availab\\w*", "slots?", "spots?", "rooms?", "spaces?", "walk[- ]?ins?", "visits?", "calendar",
);
const COMMITMENT = any(
  "(?:me|nos|te|le|les|lo|la|los|las|se) (?:\\w+ )?(?:ati?end\\w*|recib\\w*|esper\\w*|veo|vemos|ven|ve|veran?|guard\\w*|separ\\w*|anot\\w*|apunt\\w*|revis\\w* al llegar)", "esperamos", "nos vemos", "cuent[ao] con", "asegurad[oa]s?", "queda(?:s|ste|mos|ron)?", "quedo", "listos?", "listas?",
  "(?:puedo|podria|podemos|puede|puedes|pueden|quiero|quisiera|queremos|me gustaria|necesito|voy a|vamos a) (?:\\w+ )?(?:ir|pasar\\w*|llevar\\w*|dejar\\w*|traer\\w*|caer\\w*|acudir|llegar|venir|acercar\\w*)", "llevo", "caigo", "vengo", "vente", "vengan?", "pas[ae]", "pasate", "trae\\w*", "traiga\\w*", "acerca\\w*",
  "see you", "expect\\w*", "all set", "(?:you're|you are|we're|we are|it's|it is|that's) (?:\\w+ )?(?:set|in|on|good|ready)", "(?:have|put|get|got|squeeze|fit|pencil|sign|slot|count|take|hold|save) (?:me|you|us|it|him|her|them|your (?:car|place|seat))", "waiting for", "held", "guaranteed?", "secured",
  "(?:can|could|may|should|will|'ll|want to|like to|need to) (?:\\w+ )?(?:come|bring|drop|stop|swing|leave|take|pass|visit)", "come (?:in|by|over|on|to|see|whenever|any)", "coming", "bring\\w*", "drop(?:s|ping)? ?(?:off|by|in|it)", "(?:stop|swing) by",
);
const RULES = [TEMPORAL, OPENING, AVAILABILITY, COMMITMENT];

/** ¿Toca fechas, horas, horario, espacio o un compromiso de atención? Vale igual para el visitante y para la IA. */
export function touchesSchedule(text: string): boolean {
  const normalized = normalize(text);
  return RULES.some((rule) => rule.test(normalized));
}

const AFFIRMATION = /^\W*(?:si|claro|por supuesto|con gusto|desde luego|perfecto|correcto|exacto|hecho|va|ok|okay|okey|sale|seguro|de acuerdo|no hay problema|yes|yeah|yep|sure|of course|absolutely|definitely|certainly|done|perfect|great|correct|no problem|sounds good|will do|you got it)\b/;
/**
 * Un «sí, claro» suelto, justo después de hablar de horarios o citas, se lee como confirmación aunque no las mencione.
 * Una respuesta con contenido propio («Sí, trabajamos con Nissan») no se toca.
 */
export function isBareAffirmation(reply: string): boolean {
  const normalized = normalize(reply).trim();
  return AFFIRMATION.test(normalized) && normalized.split(/\s+/).length <= 5;
}

/** Lo que se entrega: el borrador de la IA, o la respuesta fija si toca el tema. `previousReply` es lo último que leyó el visitante. */
export function safeChatReply(draft: string, lang: "es" | "en", previousReply?: string): string {
  const afterSchedule = previousReply === SCHEDULE_REPLY.es || previousReply === SCHEDULE_REPLY.en;
  return touchesSchedule(draft) || (afterSchedule && isBareAffirmation(draft)) ? SCHEDULE_REPLY[lang] : draft;
}
