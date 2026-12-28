/** Avisos del taller que se pueden apagar en Talleres → Configuración. */
export const BELL_KINDS = ["request", "appointment", "cancelled", "approved", "payment", "expiring", "ready", "overdue", "site"] as const;
export type BellKind = (typeof BELL_KINDS)[number];
