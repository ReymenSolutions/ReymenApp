export function hasCatalogSubscription(org: {
  stripeSubscriptionId: string | null;
  stripeSubscriptionStatus: string | null;
  customMonthlyPriceMxn: unknown;
  customPlan: boolean;
}) {
  return Boolean(org.stripeSubscriptionId) && !org.customPlan && org.customMonthlyPriceMxn === null
    && !["canceled", "incomplete_expired"].includes(org.stripeSubscriptionStatus ?? "");
}

export const catalogPlanNotice = {
  es: "Este cliente paga una suscripción de catálogo. Cambiar el plan aquí no actualiza el cobro. Con autorización del cliente, cambia el precio en la suscripción existente de Stripe y verifica aquí el plan después de la sincronización.",
  en: "This client has a catalog subscription. Changing the plan here does not update billing. With the client's authorization, change the price on the existing Stripe subscription and verify the plan here after synchronization.",
};
