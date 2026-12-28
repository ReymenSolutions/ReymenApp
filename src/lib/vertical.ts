import type { PlatformModule } from "@prisma/client";

// Única regla de qué módulos son de otro giro. Menú, permisos, inicio, contactos y citas la leen por medio de modules.ts.
const NOT_FOR_WORKSHOP: readonly PlatformModule[] = ["REALTY", "FOOD_OPS", "REYMEN_POS"];
export const mayBelongToOtherVertical = (module: PlatformModule) => NOT_FOR_WORKSHOP.includes(module);

/** Taller: giro «workshop» en su cuenta, o sin giro definido, con Talleres activo y sin Foods. Otro giro conserva todo lo que contrató. */
export function isWorkshopBusiness(industry: string | null | undefined, active: readonly PlatformModule[]): boolean {
  if (!active.includes("WORKSHOP")) return false;
  const value = (industry ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  if (/taller|workshop|automotr|automotive|mecanic/.test(value)) return true;
  return ["", "other", "otro", "general"].includes(value) && !active.includes("FOOD_OPS");
}

export function modulesForVertical(industry: string | null | undefined, active: PlatformModule[]): PlatformModule[] {
  return isWorkshopBusiness(industry, active) ? active.filter((module) => !mayBelongToOtherVertical(module)) : active;
}

/** Plantillas de automatización que se ofrecen a un taller: las suyas y las de uso general. */
export const templateFitsWorkshop = (industry: string | null | undefined) => {
  const value = (industry ?? "").trim().toLowerCase();
  return ["", "general", "other", "otro", "all"].includes(value) || /taller|workshop|automot|mecanic/.test(value);
};
