/** Benefits explicitly requested by Taller Wolf. Not subscription prices. */
export const WOLF_LOYALTY_PLANS = [
  {
    id: "descuento-10",
    name: "Wolf · 10% de descuento",
    description: "Acumula 10 visitas y recibe un beneficio del 10% de descuento.",
    visitGoal: 10,
    rewardType: "DISCOUNT_PERCENT",
    rewardValue: 10,
    rewardName: "10% de descuento",
    rewardDescription: "Beneficio al completar 10 visitas.",
    rewardHeadline: "10 visitas · 10% de descuento",
  },
  {
    id: "aceite-gratis",
    name: "Wolf · Cambio de aceite gratis",
    description: "Acumula 10 visitas y recibe un cambio de aceite gratis.",
    visitGoal: 10,
    rewardType: "FREE_ITEM",
    rewardValue: null,
    rewardName: "Cambio de aceite gratis",
    rewardDescription: "Un cambio de aceite gratis al completar 10 visitas.",
    rewardHeadline: "10 visitas · Cambio de aceite gratis",
  },
  {
    id: "balatas-50",
    name: "Wolf · Cambio de balatas al 50%",
    description: "Acumula 10 visitas y recibe un cambio de balatas al 50%.",
    visitGoal: 10,
    // Service-specific reward: never apply an unrestricted 50% discount to a sale.
    rewardType: "CUSTOM",
    rewardValue: null,
    rewardName: "Cambio de balatas al 50%",
    rewardDescription: "50% de descuento en cambio de balatas al completar 10 visitas.",
    rewardHeadline: "10 visitas · Cambio de balatas al 50%",
  },
] as const;
