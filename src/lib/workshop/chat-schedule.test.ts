// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHAT_DISCLAIMER, SCHEDULE_REPLY, SHOP_HOURS, isBareAffirmation, safeChatReply, touchesSchedule } from "./chat-schedule";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "");

// Las cuatro que encontró la revisión, primero.
const VISITOR = [
  "¿Tienen espacio el viernes?", "Do you have space on Friday?",
  "Quiero una cita", "¿Me agendas para mañana?", "¿Tienen lugar?", "¿Hay cupo esta semana?", "¿Hay disponibilidad?", "¿Tienen un hueco al rato?", "¿Tienen campo el sábado?", "¿Y el miércoles?", "¿Y en la tarde?",
  "¿Puedo llevar mi carro?", "¿Lo puedo dejar ahorita?", "¿Me atienden sin cita?", "¿Me lo reciben el 15/12?", "¿A las 5 se puede?", "¿Para cuándo?", "¿Cuándo puedo ir?", "¿Qué horario tienen?", "¿Abren los domingos?", "¿A qué hora cierran?", "¿Están abiertos?", "Quisiera apartar un lugar", "¿Mi cita ya está confirmada?", "Voy a pasar al taller",
  "Any openings this week?", "Can you fit me in?", "Can I bring my car in?", "Could I drop it off?", "Is there room tomorrow?", "Do you have a slot at 3?", "Are you open on Saturday?", "What are your hours?", "When can I come?", "How about the 5th?", "Can I book?", "I'd like to schedule a visit", "Do you take walk-ins?", "Is 10 am ok?", "What about next week?", "Is my appointment confirmed?",
];
const AGENT = [
  "Tu lugar está confirmado para el viernes", "Your spot is confirmed for Friday",
  "Ya te agendé para mañana", "Quedaste para el lunes", "Listo, te esperamos", "Claro, nos vemos el martes", "Sí hay espacio", "Sí tenemos lugar", "Te aparté un lugar", "Tu cita está reservada", "Pasa cuando quieras", "Puedes traerlo a las 10", "Vente al rato", "Aquí te recibimos", "Te atendemos con gusto", "El sábado por la mañana está bien", "Cuenta con ello el 12 de enero", "Estará listo en 2 horas", "Abrimos a las 8", "Los domingos cerramos", "Te guardo el lugar", "Ya quedó confirmado",
  "You're all set", "You're in for Monday", "See you tomorrow at 10", "We have you down for 3 pm", "I saved you a spot", "Yes, we have openings", "Come by any time", "You can bring it in", "We'll be expecting you", "We're open until 8", "It will be ready in two hours", "I booked you in", "Friday works", "We can take you now", "Your visit is scheduled", "We'll hold your place",
  // Negativas: tampoco le toca a la IA decir que no hay.
  "No puedo agendarte", "No hay espacio el viernes", "No tenemos cupo", "Tu cita no está confirmada", "Hoy no abrimos", "No te puedo recibir mañana",
  "I can't book that for you", "We have no availability on Friday", "There is no room this week", "Your appointment is not confirmed", "We are closed on Sunday",
];
const ALLOWED = [
  "Sí, trabajamos con Nissan", "Revisamos frenos, suspensión y transmisión", "La garantía es de 90 días o 5,000 km en mano de obra", "Estamos en Burocratas 515, Monterrey", "Te entregamos las refacciones que se reemplazaron", "Puede ser la balata o el disco", "Aparte, incluye el filtro de aceite", "¿Trabajan con Nissan?", "Mi carro hace ruido cada vez que freno", "¿Cuánto cuesta una afinación?", "Mi auto no arranca",
  "Yes, we work on Nissan", "We repair brakes and suspension", "Labor has a 90 days or 5,000 km warranty", "It makes a noise every time I brake", "Do you work on Hondas?", "How much is an oil change?", "We are at Burocratas 515, Monterrey",
];

describe("el chat no habla de fechas, espacio ni compromisos", () => {
  it.each([...VISITOR, ...AGENT])("detiene: %s", (text) => {
    for (const variant of [text, plain(text), text.toUpperCase(), plain(text).toLowerCase()]) expect(touchesSchedule(variant), variant).toBe(true);
  });

  it.each(ALLOWED)("deja pasar: %s", (text) => {
    expect(touchesSchedule(text)).toBe(false);
    expect(touchesSchedule(plain(text))).toBe(false);
  });

  // Combinaciones que nadie escribió a mano: cualquier momento con cualquier compromiso.
  it("detiene toda combinación de momento y compromiso, en ambos idiomas", () => {
    const es = { when: ["hoy", "mañana", "el lunes", "el sábado", "a las 4", "a las cuatro", "el 3 de marzo", "el 12/01", "esta semana", "la próxima semana", "en la tarde", "al rato"], what: ["te veo", "sí se puede", "aquí estamos", "tu carro entra", "no hay problema", "va", "imposible", "lo checamos", "queda apuntado"] };
    const en = { when: ["today", "tomorrow", "on Monday", "Sat", "at 4", "at four", "on March 3", "on 01/12", "this week", "next week", "in the afternoon", "later"], what: ["that works", "we got you", "no problem", "we can do it", "sounds good", "not possible", "you are down", "we'll look at it"] };
    for (const { when, what } of [es, en]) for (const w of when) for (const x of what) {
      expect(touchesSchedule(`${x} ${w}`), `${x} ${w}`).toBe(true);
      expect(touchesSchedule(plain(`${w}, ${x}`)), `${w}, ${x}`).toBe(true);
    }
  });

  it("un «sí, claro» suelto tras la respuesta fija no se entrega como confirmación; una respuesta con contenido sí", () => {
    for (const yes of ["Sí, claro.", "Claro que sí", "Perfecto", "Con gusto", "Yes, of course!", "Sure thing", "Sounds good"]) {
      expect(isBareAffirmation(yes), yes).toBe(true);
      expect(safeChatReply(yes, "es", SCHEDULE_REPLY.en)).toBe(SCHEDULE_REPLY.es);
      expect(safeChatReply(yes, "es", "Reparamos frenos")).toBe(yes);
    }
    expect(safeChatReply("Sí, trabajamos con Nissan, Honda y Toyota", "es", SCHEDULE_REPLY.es)).toBe("Sí, trabajamos con Nissan, Honda y Toyota");
  });
});

describe("textos fijos", () => {
  const site = (file: string) => readFileSync(`sites/taller-wolf/v8/${file}`, "utf8");
  it("todas las páginas muestran el aviso en la ventana, en español e inglés", () => {
    for (const page of ["index", "servicios", "proceso", "garantia", "ubicacion", "cotizar", "agendar", "privacidad", "terminos", "cookies"]) {
      expect(site(`${page}.html`)).toContain(`id="chat-notice">${CHAT_DISCLAIMER.es}</p>`);
    }
    expect(site("assets/i18n-en.js")).toContain(CHAT_DISCLAIMER.en);
  });
  it("el horario es el publicado en el sitio y la respuesta incluye el aviso", () => {
    expect(site("index.html")).toContain("Lunes a viernes, 9:00 am a 7:00 pm");
    expect(site("index.html")).toContain("Sábado, 9:00 am a 3:00 pm");
    for (const lang of ["es", "en"] as const) {
      expect(SCHEDULE_REPLY[lang]).toContain(SHOP_HOURS[lang]);
      expect(SCHEDULE_REPLY[lang]).toContain(CHAT_DISCLAIMER[lang]);
    }
  });
});
