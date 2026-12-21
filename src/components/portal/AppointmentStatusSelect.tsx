"use client";

import { useState } from "react";
import { toast } from "sonner";
import { updateAppointmentStatus } from "@/actions/appointments";
import { usePreferences } from "@/context/preferences";
import type { AppointmentStatus } from "@prisma/client";
import { getErrorMessage } from "@/lib/user-error";
import { remindCustomerText } from "@/components/appointments/presentation";

const OPTIONS_ES: { value: AppointmentStatus; label: string }[] = [
  { value: "SCHEDULED", label: "Programada" },
  { value: "CONFIRMED", label: "Confirmada" },
  { value: "COMPLETED", label: "Completada" },
  { value: "CANCELLED", label: "Cancelada" },
  { value: "NO_SHOW", label: "No asistió" },
];

const OPTIONS_EN: { value: AppointmentStatus; label: string }[] = [
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "CONFIRMED", label: "Confirmed" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "NO_SHOW", label: "No show" },
];

export function AppointmentStatusSelect({
  appointmentId,
  currentStatus,
  onStatusChange,
  disabled = false,
  onPendingChange, onCancel,
}: {
  appointmentId: string;
  currentStatus: AppointmentStatus;
  onStatusChange?: (status: AppointmentStatus) => void;
  disabled?: boolean;
  onCancel?:()=>void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const { lang } = usePreferences();
  const [status, setStatus] = useState<AppointmentStatus>(currentStatus);
  const [loading, setLoading] = useState(false);
  const options = lang === "es" ? OPTIONS_ES : OPTIONS_EN;

  async function handleChange(newStatus: AppointmentStatus) {
    if (newStatus === status || loading || disabled) return;
    if (newStatus==="CANCELLED") return onCancel?.();
    setLoading(true);
    onPendingChange?.(true);
    try {
      const result = await updateAppointmentStatus(appointmentId, newStatus);
      setStatus(newStatus);
      onStatusChange?.(newStatus);
      toast.success(lang === "es" ? "Estado actualizado" : "Status updated", result?.remindCustomer ? { description: remindCustomerText(lang === "es"), duration: 10000 } : undefined);
    } catch (e) {
      toast.error(getErrorMessage(e, "Error"));
    } finally {
      setLoading(false);
      onPendingChange?.(false);
    }
  }

  return (
    <select
      aria-label={lang === "es" ? "Cambiar estado" : "Change status"}
      value={status}
      onChange={(e) => handleChange(e.target.value as AppointmentStatus)}
      disabled={loading || disabled}
      className="rounded border border-slate-200 bg-white py-1 px-2 text-xs text-slate-600 focus:border-brand-400 focus:outline-none disabled:opacity-50 cursor-pointer"
    >
      {options.filter(opt=>opt.value!=="CANCELLED" || status==="CANCELLED" || onCancel).map((opt) => (
        <option key={opt.value} value={opt.value}>{opt.label}</option>
      ))}
    </select>
  );
}
