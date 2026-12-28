// Módulo puro (cliente y servidor): reglas mínimas para la evidencia de «más caro que nuevo».
// Revisión 11-dic ronda 2: un texto basura repetido con suficiente longitud no debe contar como evidencia.

const WORD = /[a-záéíóúüñ]{3,}/gi;

function letters(s: string) {
  return s.toLowerCase().replace(/[^a-záéíóúüñ0-9]/g, "");
}

/** Basura: pocas letras distintas, un carácter que domina, un patrón corto repetido o ninguna palabra real. */
export function looksLikeJunk(raw: string): boolean {
  const s = letters(raw);
  if (s.length < 3) return true;
  const unique = new Set(s).size;
  if (s.length >= 8 && unique < 4) return true;
  const top = Math.max(...[...new Set(s)].map((c) => s.split(c).length - 1));
  if (s.length >= 6 && top / s.length > 0.45) return true;
  if (/^(.{1,6})\1{2,}.{0,6}$/.test(s)) return true;
  if (!(raw.match(WORD) ?? []).some((w) => /[aeiouáéíóú]/i.test(w))) return true;
  return false;
}

/** Fuente identificable: un enlace https con dominio real, o el nombre de una tienda (palabras reales). */
export function validSource(raw: string): boolean {
  const s = raw.trim();
  if (s.length < 3) return false;
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) && !/^(localhost|example\.)/i.test(u.hostname);
    } catch {
      return false;
    }
  }
  return !looksLikeJunk(s);
}

/** Explicación real: al menos 15 caracteres, 3 palabras distintas y sin repetir la misma palabra una y otra vez. */
export function validExplanation(raw: string): boolean {
  const s = raw.trim();
  if (s.length < 15 || looksLikeJunk(s)) return false;
  const words = (s.toLowerCase().match(WORD) ?? []);
  const distinct = new Set(words);
  if (distinct.size < 3) return false;
  if (words.length >= 4 && distinct.size / words.length < 0.5) return false;
  return true;
}

/** Fecha AAAA-MM-DD de los últimos 30 días (no futura). `now` permite probarlo. */
export function validCheckedOn(day: string, now = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) return false;
  return d.getTime() <= now.getTime() + 36 * 3_600_000 && now.getTime() - d.getTime() <= 31 * 86_400_000;
}
