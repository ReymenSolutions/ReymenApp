"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createLead } from "@/actions/leads";
import { usePreferences } from "@/context/preferences";
import { useEnabledModules } from "@/context/modules";
import { translateMessage } from "@/lib/user-error";

const schema = z.object({
  name: z.string().min(1, "Nombre requerido"),
  email: z.string().email("Email inválido").optional().or(z.literal("")),
  phone: z.string().optional(),
  source: z.string().optional(),
  notes: z.string().optional(),
});

type FormData = z.infer<typeof schema>;

export function CreateLeadDialog() {
  const { lang } = usePreferences();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [duplicates, setDuplicates] = useState<{ id: string; name: string; phone: string | null; email: string | null }[]>([]);

  const { register, handleSubmit, setValue, reset, formState: { errors } } = useForm<FormData>({
    resolver: zodResolver(schema),
  });

  async function onSubmit(data: FormData, confirmed = false) {
    setLoading(true);
    const fd = new FormData();
    Object.entries(data).forEach(([k, v]) => v !== undefined && fd.append(k, v));
    try {
      if (!confirmed) fd.append("checkDuplicates", "1");
      const result = await createLead(fd);
      if (!result.success) { setDuplicates(result.duplicates); return; }
      setDuplicates([]);
      toast.success(lang === "es" ? "Lead creado exitosamente" : "Lead created successfully");
      reset();
      setOpen(false);
    } catch {
      toast.error(lang === "es" ? "Error al crear lead" : "Error creating lead");
    } finally {
      setLoading(false);
    }
  }

  const resale = useEnabledModules().includes("RESALE");
  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) setDuplicates([]); }}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="h-4 w-4" />
          {/* Reventa (ronda 8): «lead» se dice «contacto». */}
          {lang === "es" ? (resale ? "Agregar contacto" : "Nuevo contacto") : "New lead"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{lang === "es" ? "Agregar lead manualmente" : "Add lead manually"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit((data) => onSubmit(data))} onChange={() => setDuplicates([])} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="createleaddialog-f1">{lang === "es" ? "Nombre *" : "Name *"}</Label>
            <Input id="createleaddialog-f1" placeholder={lang === "es" ? "María López" : "Jane Doe"} {...register("name")} />
            {errors.name && <p className="text-xs text-red-500">{translateMessage(errors.name.message)}</p>}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="createleaddialog-f2">Email</Label>
              <Input id="createleaddialog-f2" type="email" placeholder="maria@email.com" {...register("email")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="createleaddialog-f3">{lang === "es" ? "Teléfono" : "Phone"}</Label>
              <Input id="createleaddialog-f3" placeholder="+52 55 1234 5678" {...register("phone")} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>{lang === "es" ? "Fuente" : "Source"}</Label>
            <Select onValueChange={(v) => setValue("source", v)} defaultValue="manual">
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="manual">Manual</SelectItem>
                <SelectItem value="whatsapp">WhatsApp</SelectItem>
                <SelectItem value="web">Web</SelectItem>
                <SelectItem value="referral">{lang === "es" ? "Referido" : "Referral"}</SelectItem>
                <SelectItem value="other">{lang === "es" ? "Otro" : "Other"}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="createleaddialog-f4">{lang === "es" ? "Notas" : "Notes"}</Label>
            <Textarea id="createleaddialog-f4" placeholder={lang === "es" ? "Información adicional..." : "Additional information..."} rows={3} {...register("notes")} />
          </div>
          {duplicates.length > 0 && (
            <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p className="font-semibold">{lang === "es" ? "Ya existe un contacto con ese teléfono o correo" : "A contact with that phone or email already exists"}</p>
              <ul className="mt-1">{duplicates.slice(0, 5).map((d) => <li key={d.id}><Link className="underline" href={`/portal/leads/${d.id}`}>{d.name}</Link> · {d.phone ?? d.email}</li>)}</ul>
              <Button type="button" variant="outline" size="sm" className="mt-2" disabled={loading} onClick={() => void handleSubmit((data) => onSubmit(data, true))()}>{lang === "es" ? "Es otra persona, crear de todos modos" : "It's someone else, create anyway"}</Button>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{lang === "es" ? "Cancelar" : "Cancel"}</Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {lang === "es" ? "Crear lead" : "Create lead"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
