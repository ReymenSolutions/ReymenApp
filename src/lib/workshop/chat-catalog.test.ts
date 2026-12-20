// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHAT_CATALOG, CHAT_DISCLAIMER, appointmentText, catalogIdOf, catalogText, chooseChatReply, parseChoice } from "./chat-catalog";

const site = (file: string) => readFileSync(`sites/taller-wolf/v8/${file}`, "utf8");
const PAGES = ["index", "servicios", "proceso", "garantia", "ubicacion", "cotizar", "agendar", "privacidad", "terminos", "cookies"];
const entries = Object.entries(CHAT_CATALOG);

describe("catálogo del chat", () => {
  it("ningún texto afirma una cita, un espacio, un precio ni un plazo de entrega", () => {
    const server = (["form", "status"] as const).map((state) => [state, { es: appointmentText(state, "es"), en: appointmentText(state, "en") }] as const);
    for (const [id, entry] of [...entries, ...server]) for (const lang of ["es", "en"] as const) {
      // El aviso fijo es la única mención permitida de una confirmación.
      const text = entry[lang].replace(CHAT_DISCLAIMER[lang], "");
      expect(text, id).not.toMatch(/confirmad|agendad|apartad|reservad|te esperamos|nos vemos|hay (espacio|lugar|cupo)|queda(ste|s)? (listo|apuntad)|calendario/i);
      expect(text, id).not.toMatch(/confirmed|booked|scheduled|reserved|see you|all set|locked in|we have (room|space|an opening)|calendar/i);
      expect(text, id).not.toMatch(/\$|\bpesos\b|\bMXN\b|hoy|mañana|today|tomorrow|\bminut|en \d+ (horas|días)|in \d+ (hours|days)/i);
    }
    for (const lang of ["es", "en"] as const) expect(catalogText("appointment", lang)).toContain(CHAT_DISCLAIMER[lang]);
  });

  it("solo usa datos publicados en el sitio", () => {
    const services = site("servicios.html"), english = site("assets/i18n-en.js");
    const published = Object.entries(JSON.parse(site("assets/service-options.js").replace(/^window\.TW_SERVICES = |;\s*$/g, "")) as Record<string, { es: string; en: string }>);
    expect(entries.filter(([id]) => id.startsWith("service:")).map(([id]) => id.slice(8)).sort()).toEqual(published.map(([id]) => id).sort());
    for (const [id, name] of published) {
      const [es, en] = (["es", "en"] as const).map((lang) => catalogText(`service:${id}`, lang));
      expect(es.startsWith(`${name.es}: `)).toBe(true);
      expect(en.startsWith(`${name.en}: `)).toBe(true);
      expect(services).toContain(es.slice(name.es.length + 2, es.indexOf(" Puedes pedir")));
      expect(english).toContain(en.slice(name.en.length + 2, en.indexOf(" You can request")));
      expect(catalogText("services", "es")).toContain(name.es);
      expect(catalogText("services", "en")).toContain(name.en);
    }
    const facts: [string, string, string[]][] = [
      ["hours", "ubicacion.html", ["9:00 am a 7:00 pm", "9:00 am a 3:00 pm"]],
      ["location", "ubicacion.html", ["Burocratas 515, Col. Burócratas del Estado, 64380 Monterrey, N.L.", "871 107 9931"]],
      ["warranty", "garantia.html", ["5,000", "lo que ocurra primero", "Nada adicional se hace sin que lo apruebes antes"]],
    ];
    for (const [id, page, texts] of facts) for (const text of texts) {
      expect(catalogText(id, "es")).toContain(text);
      expect(site(page)).toContain(text);
    }
    const menu = site("index.html");
    for (const label of ["Cotizar", "Agendar cita"]) expect(menu).toContain(`>${label}</a>`);
    for (const label of ["Get a quote", "Book a visit"]) expect(english).toContain(`"${label}"`);
  });

  it("cada texto se reconoce como aprobado y ningún otro", () => {
    for (const [id, entry] of entries) for (const text of [entry.es, entry.en]) expect(catalogIdOf(text)).toBe(id);
    for (const lang of ["es", "en"] as const) {
      expect(catalogIdOf(appointmentText("off", lang))).toBe("appointment");
      expect(catalogIdOf(appointmentText("form", lang))).toBe("appointment_form");
      expect(catalogIdOf(appointmentText("status", lang))).toBe("appointment_status");
      expect(appointmentText("form", lang)).toContain(CHAT_DISCLAIMER[lang]);
    }
    expect(catalogIdOf("Tu cita está confirmada")).toBeNull();
    expect(catalogIdOf(`${catalogText("hours", "es")} Te esperamos hoy.`)).toBeNull();
  });

  it("acepta solo el identificador, en el formato exacto", () => {
    expect(parseChoice('{"id":"hours"}')).toBe("hours");
    expect(parseChoice('```json\n{"id":"service:frenos"}\n```')).toBe("service:frenos");
    for (const bad of ["", "hours", '{"id":"appointment_form"}', '{"id":"appointment_status"}', '{"id":"handoff"}', '{"id":"appointment_confirmed"}', '{"id":"constructor"}', '{"id":"__proto__"}', '{"id":["hours"]}', '[{"id":"hours"}]', '{"id":"hours","reply":"Tu cita está confirmada"}', '{"action":"reply","reply":"Your appt is locked in"}', '{"id":"hours"} Ya estás en el calendario', "null"]) {
      expect(parseChoice(bad), bad).toBeNull();
    }
  });

  it("la ventana muestra siempre el aviso, en español e inglés", () => {
    for (const page of PAGES) expect(site(`${page}.html`)).toContain(`id="chat-notice">${CHAT_DISCLAIMER.es}</p>`);
    expect(site("assets/i18n-en.js")).toContain(CHAT_DISCLAIMER.en);
  });
});

describe("modo simulado (AI_DRAFT_PROVIDER=mock)", () => {
  afterEach(() => vi.unstubAllEnvs());
  it.each([["¿Qué horario tienen?", "hours"], ["Quiero una cita", "appointment"], ["¿Cuánto cuesta una afinación?", "quote"], ["Mi auto rechina", "service:frenos"], ["Where are you?", "location"], ["asdf", "clarify"]])("%s → %s, sin clave de IA", async (content, id) => {
    vi.stubEnv("AI_DRAFT_PROVIDER", "mock");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await chooseChatReply("org", "conv", [{ role: "USER", content }])).toMatchObject(id ? { action: "reply", id } : { action: "handoff" });
  });
});

describe("festivos y días concretos", () => {
  beforeEach(() => { vi.stubEnv("AI_DRAFT_PROVIDER", "mock"); });
  afterEach(() => vi.unstubAllEnvs());
  const ask = (content: string) => chooseChatReply("org", "conv", [{ role: "USER", content }]);
  // El proveedor simulado elige «hours» en todas: quien las detiene es el servidor.
  it.each(["¿Abren hoy?", "¿ABREN MAÑANA?", "¿Qué horario tienen en Navidad?", "¿Cierran el día festivo?", "Horario del 16 de septiembre", "¿Abren en el puente?", "Are you open today?", "Open on Christmas?", "Are you open right now?", "What are your holiday hours?", "Are you open on May 1?"])("%s pasa a una persona", async (text) => {
    expect(await ask(text)).toEqual({ action: "handoff", reason: "pregunta si el taller abre un día concreto" });
  });
  it.each(["¿Qué horario tienen?", "¿Abren los sábados?", "¿A qué hora abren en la mañana?", "What are your hours?", "Are you open on Saturdays?"])("%s recibe el horario general", async (text) => {
    expect(await ask(text)).toEqual({ action: "reply", id: "hours" });
  });
  it("una cita para hoy sigue siendo una cita", async () => {
    expect(await ask("Quiero una cita para hoy")).toEqual({ action: "reply", id: "appointment" });
  });
});
