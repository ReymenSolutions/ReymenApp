"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarClock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger,
} from "@/components/ui/dialog";
import { usePreferences } from "@/context/preferences";
import { rescheduleAppointment } from "@/actions/appointments";
import { getErrorMessage } from "@/lib/user-error";
import { remindCustomerText } from "@/components/appointments/presentation";

import { appointmentInputDate, appointmentInputValue } from "@/lib/appointments/datetime-input";

export function RescheduleAppointmentDialog({
  appointmentId,
  currentStart,
  currentEnd,
  triggerLabel,
  disabled = false,
  timezone,
}: {
  appointmentId: string;
  currentStart: Date;
  currentEnd: Date;
  triggerLabel?: string;
  disabled?: boolean;
  timezone: string;
}) {
  const { lang } = usePreferences();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const durationMs = currentEnd.getTime() - currentStart.getTime();
  const [startTime, setStartTime] = useState(appointmentInputValue(currentStart, timezone));

  async function handleSubmit() {
    setLoading(true);
    try {
      const newStart = appointmentInputDate(startTime, timezone);
      const newEnd = new Date(newStart.getTime() + durationMs);
      const result = await rescheduleAppointment({ appointmentId, startTime: newStart.toISOString(), endTime: newEnd.toISOString() });
      toast.success(lang === "es" ? "Cita reprogramada" : "Appointment rescheduled", result?.remindCustomer ? { description: remindCustomerText(lang === "es"), duration: 10000 } : undefined);
      setOpen(false);
      router.refresh();
    } catch (e) {
      toast.error(getErrorMessage(e, (lang === "es" ? "Error al reprogramar" : "Error rescheduling")));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          disabled={disabled}
          className="rounded p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-700"
          title={lang === "es" ? "Reprogramar" : "Reschedule"}
        >
          <CalendarClock className="h-3.5 w-3.5" />
          {triggerLabel && <span>{triggerLabel}</span>}
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{lang === "es" ? "Reprogramar cita" : "Reschedule appointment"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <p className="text-xs text-slate-500">{lang === "es" ? "Zona horaria del negocio" : "Business timezone"}: {timezone}</p>
          <Label htmlFor="rescheduleappointmentdialog-f1">{lang === "es" ? "Nueva fecha y hora de inicio" : "New start date and time"}</Label>
          <Input id="rescheduleappointmentdialog-f1" type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          <p className="text-xs text-slate-400">
            {lang === "es" ? "Se conserva la duración original de la cita." : "The appointment's original duration is preserved."}
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>{lang === "es" ? "Cancelar" : "Cancel"}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {lang === "es" ? "Reprogramar" : "Reschedule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
