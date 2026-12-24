// Módulo puro (cliente y servidor): motivos de bloqueo del validador, en español e inglés.
export type BlockReason =
  | "SIN_PRECIO_APROBADO"
  | "PRODUCTO_NO_DISPONIBLE"
  | "MONTO_NO_PERMITIDO"
  | "MENCIONA_COSTO"
  | "MENCIONA_PISO"
  | "MENCIONA_GANANCIA"
  | "PROMESA_NO_PERMITIDA"
  | "PIDE_CODIGO"
  | "MENSAJE_VACIO";

export const BLOCK_REASON_LABELS: Record<BlockReason, { es: string; en: string }> = {
  SIN_PRECIO_APROBADO: { es: "El producto no tiene precio aprobado.", en: "The product has no approved price." },
  PRODUCTO_NO_DISPONIBLE: { es: "El producto no está disponible (apartado, agotado o pausado).", en: "The product is not available." },
  MONTO_NO_PERMITIDO: { es: "Menciona un precio fuera de la escalera aprobada.", en: "Mentions a price outside the approved ladder." },
  MENCIONA_COSTO: { es: "Revela el costo (dato interno).", en: "Reveals the cost (internal)." },
  MENCIONA_PISO: { es: "Revela el mínimo que aceptas (dato privado).", en: "Reveals the floor price (internal)." },
  MENCIONA_GANANCIA: { es: "Habla de ganancia o margen (dato interno).", en: "Mentions profit or margin (internal)." },
  PROMESA_NO_PERMITIDA: { es: "Hace una promesa no permitida (autenticidad, envío, entrega, apartado o pago).", en: "Makes a disallowed promise." },
  PIDE_CODIGO: { es: "Pide un código de verificación.", en: "Asks for a verification code." },
  MENSAJE_VACIO: { es: "El mensaje está vacío.", en: "The message is empty." },
};
