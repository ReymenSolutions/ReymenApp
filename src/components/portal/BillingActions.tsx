"use client";

import { useState } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { Loader2, CreditCard, ExternalLink, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createCheckoutSession, createBillingPortalSession } from "@/actions/billing";
import { usePreferences } from "@/context/preferences";
import { getErrorMessage } from "@/lib/user-error";

interface BillingActionsProps {
  hasActiveSubscription: boolean;
  paidUntil?: string;
  plans: { key: string; name: string }[];
}

export function BillingActions({ hasActiveSubscription, plans, paidUntil }: BillingActionsProps) {
  const { lang } = usePreferences();
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);

  const expiry = paidUntil && new Date(paidUntil).toLocaleString(lang === "es" ? "es-MX" : "en-US");
  const warning = expiry && (lang === "es"
    ? `Tu acceso ya está cubierto hasta el ${expiry}. Si contratas con tarjeta ahora, el cobro empieza hoy y los días restantes no se suman al nuevo periodo. Para aprovecharlos, espera al vencimiento.`
    : `Your access is covered until ${expiry}. If you subscribe by card now, billing starts today and your remaining days will not be added to the new period. Wait until your access expires to use those days.`);

  async function handleUpgrade(plan: string) {
    if (warning && !window.confirm(warning + (lang === "es" ? " ¿Continuar al pago?" : " Continue to checkout?"))) return;
    setLoadingPlan(plan);
    try {
      const { url } = await createCheckoutSession(plan, Boolean(warning));
      window.location.assign(url);
    } catch (e) {
      toast.error(getErrorMessage(e, (lang === "es" ? "Error al iniciar el pago" : "Error starting payment")));
      setLoadingPlan(null);
    }
  }

  async function handleManageBilling() {
    setLoadingPlan("portal");
    try {
      const { url } = await createBillingPortalSession();
      window.location.assign(url);
    } catch (e) {
      toast.error(getErrorMessage(e, (lang === "es" ? "Error al abrir la facturación" : "Error opening billing")));
      setLoadingPlan(null);
    }
  }

  if (hasActiveSubscription) {
    return (
      <Button variant="outline" size="sm" className="w-full" onClick={handleManageBilling} disabled={loadingPlan === "portal"}>
        {loadingPlan === "portal" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
        {lang === "es" ? "Gestionar facturación" : "Manage billing"}
      </Button>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {warning && plans.length > 0 && <p className="w-full text-sm text-amber-800">{warning}</p>}
      {plans.map(plan => <Button key={plan.key} variant="outline" size="sm" onClick={() => handleUpgrade(plan.key)} disabled={loadingPlan !== null}>
        {loadingPlan === plan.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
        {lang === "es" ? "Contratar" : "Subscribe to"} {plan.name}
      </Button>)}
      {/* Business puede tener precio pactado por cliente: no hay un precio fijo que
          cobrar en Stripe, se pide una cotización por Solicitudes. */}
      <Button asChild variant="outline" size="sm" className="flex-1">
        <Link href="/portal/requests">
          <MessageSquare className="h-4 w-4" />
          {lang === "es" ? "Solicitar cotización" : "Request a quote"}
        </Link>
      </Button>
    </div>
  );
}
