/** Tenant-scoped visual defaults. Rewards and visit rules always come from the program. */
export const WOLF_LOYALTY_STYLE = { cardColor: "#111214", cardAccent: "#E30613", cardIcon: "car", cardTemplate: "premium" } as const;
export function loyaltyBranding(
  org: { slug: string; logoUrl?: string | null },
  program: { cardColor?: string | null; cardAccent?: string | null; cardIcon?: string | null; cardTemplate?: string | null },
) {
  const wolf = org.slug === "taller-wolf";
  const premium = wolf && (program.cardTemplate || "premium") === "premium";
  const logo = premium ? "/taller-wolf-logo-transparente.webp" : "/taller-wolf-logo-limpio.png";
  return {
    wolf,
    logoUrl: wolf && premium && (!org.logoUrl || org.logoUrl === "/taller-wolf-logo-limpio.png") ? logo : org.logoUrl || (wolf ? logo : null),
    theme: wolf ? {
      cardTemplate: program.cardTemplate || "premium",
      cardColor: program.cardColor || WOLF_LOYALTY_STYLE.cardColor,
      cardAccent: program.cardAccent || WOLF_LOYALTY_STYLE.cardAccent,
      cardIcon: program.cardIcon || WOLF_LOYALTY_STYLE.cardIcon,
    } : program,
  };
}
