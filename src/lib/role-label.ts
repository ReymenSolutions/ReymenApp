const LABELS: Record<string, [es: string, en: string]> = {
  SUPER_ADMIN: ["Administrador Reymen", "Reymen admin"], ADMIN: ["Administrador", "Admin"], OWNER: ["Dueño", "Owner"], MANAGER: ["Gerente", "Manager"], AGENT: ["Agente", "Agent"], VIEWER: ["Solo lectura", "Read only"],
};
/** El puesto como lo diría una persona, no como se guarda. */
export const roleLabel = (role: string, lang: string) => LABELS[role]?.[lang === "en" ? 1 : 0] ?? role;
