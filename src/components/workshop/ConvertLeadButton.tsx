"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { convertLeadToCustomer } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";

/** Prospecto → cliente, y de ahí directo a registrar su auto. */
export function ConvertLeadButton({ leadId, es }: { leadId: string; es: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function convert() {
    setBusy(true);
    try {
      const customer = await convertLeadToCustomer(leadId);
      toast.success(customer.created ? (es ? "Ya es cliente. Registra su auto." : "Now a customer. Add their vehicle.") : (es ? "Ya era cliente. Registra su auto." : "Already a customer. Add their vehicle."));
      router.push(`/portal/workshop?tab=vehicles&customerId=${customer.id}#new-vehicle`);
    } catch (error) {
      toast.error(getErrorMessage(error, es ? "No se pudo convertir" : "Could not convert"));
      setBusy(false);
    }
  }
  return <button type="button" onClick={convert} disabled={busy} className="min-h-11 rounded-md bg-[#245A9F] px-4 py-2 text-sm font-semibold text-[#fff] hover:bg-[#1C4A84] disabled:opacity-50">{busy ? (es ? "Convirtiendo…" : "Converting…") : (es ? "Convertir a cliente" : "Convert to customer")}</button>;
}
