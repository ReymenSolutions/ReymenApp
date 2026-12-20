import { z } from "zod";

export const approval = z.discriminatedUnion("via", [
  z.object({via:z.literal("WhatsApp"),reference:z.string().trim().min(3).max(300)}),
  z.object({via:z.enum(["En persona","Llamada"]),name:z.string().trim().min(2).max(120),
    when:z.iso.datetime({local:true}).refine(v => v.includes("T") && v.length === 16),
    note:z.string().trim().min(3).max(500)}),
]);
