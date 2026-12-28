/** Descansos obligatorios en México (art. 74 de la Ley Federal del Trabajo), sin las jornadas electorales. AAAA-MM-DD. */
export function officialHolidays(year: number): string[] {
  const day = (month: number, date: number) => `${year}-${String(month).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
  const monday = (month: number, nth: number) => {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return day(month, 1 + ((8 - first) % 7) + (nth - 1) * 7);
  };
  return [
    day(1, 1), monday(2, 1), monday(3, 3), day(5, 1), day(9, 16),
    // Cambio del Poder Ejecutivo Federal: cada seis años desde 2024.
    ...(year >= 2024 && (year - 2024) % 6 === 0 ? [day(10, 1)] : []),
    monday(11, 3), day(12, 25),
  ];
}

/** Festivos cerrados de fábrica, menos los que el taller marcó como abiertos, más los días que cerró por su cuenta. */
export function closedDaysFor(year: number, closed: readonly string[], opened: readonly string[]): string[] {
  const official = [year - 1, year, year + 1, year + 2].flatMap(officialHolidays);
  return [...new Set([...official.filter((d) => !opened.includes(d)), ...closed])].sort();
}
