import {z} from "zod";

// Lista cerrada también en cada línea. Ningún campo monetario forma parte del borrador técnico.
export const mechanicContent = z.object({
  vehicle:z.string().trim().min(3).max(160),
  title:z.string().trim().min(2).max(160),
  lines:z.array(z.object({
    tipo:z.enum(["REFACCION","MANO_DE_OBRA","SERVICIO"]),
    concepto:z.string().trim().min(2).max(160),
    cantidad:z.string().regex(/^\d{1,7}(?:\.\d{1,3})?$/).refine(v=>Number(v)>0),
    unidad:z.string().trim().min(1).max(24),
  }).strict()).min(1).max(100)
}).strict();
export type MechanicContent=z.infer<typeof mechanicContent>;

// El descarte se guarda dentro del contenido: se conserva el registro sin migración.
export function isDiscardedDraft(content:unknown) {
  return !!content && typeof content==="object" && "discarded" in content;
}

export function readDraft(content:unknown):MechanicContent {
  if (!isDiscardedDraft(content)) return mechanicContent.parse(content);
  const rest={...content as Record<string,unknown>};
  delete rest.discarded;
  return mechanicContent.parse(rest);
}
