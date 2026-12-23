import { z } from "zod";

/** Los modelos salen un año antes; más allá de eso es un error de captura. */
export function maxVehicleYear(now = new Date()): number {
  return now.getFullYear() + 1;
}

/** El tope se calcula al validar, no al arrancar el servidor. */
export const vehicleYear = z.coerce.number().int().min(1900).refine((year) => year <= maxVehicleYear(), { message: "Revisa el año del vehículo" });
