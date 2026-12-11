"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { disableResaleCatalogFeed, rotateResaleCatalogToken, saveResaleSettings } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { tr, type Lang } from "@/lib/resale/labels";
import { bigInput, btnPrimary, btnSecondary, btnSoft, card, input } from "./ui";

export function ResaleSettingsForm({ lang, minProfitMxn, reservationHours, feedUrl, contactUrl }: { lang: Lang; minProfitMxn: string; reservationHours: number; feedUrl: string | null; contactUrl: string }) {
  const t = tr(lang);
  const router = useRouter();
  const [profit, setProfit] = useState(minProfitMxn);
  const [hours, setHours] = useState(String(reservationHours));
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await saveResaleSettings({ minProfitMxn: profit.trim() || null, reservationHours: Number(hours) });
      toast.success(t("Guardado", "Saved"));
      router.push("/portal/reventa");
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar", "Could not save"))); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-3.5">
      <div className={card}>
        <p className="text-2xl font-black leading-tight">{t("¿Cuánto quieres ganar como mínimo por pieza?", "Minimum profit per item?")}</p>
        <p className="mt-1 text-sm text-slate-500">{t("Con esto Reymen calcula tu precio piso: costo + esta ganancia. Nunca se le muestra al cliente.", "Reymen uses it for your floor price: cost + this profit. Never shown to customers.")}</p>
        <input className={`${bigInput} mt-3`} inputMode="decimal" placeholder="$" value={profit} onChange={(e) => setProfit(e.target.value)} />
      </div>
      <div className={card}>
        <p className="font-black">{t("¿Cuántas horas dura un apartado?", "How many hours does a hold last?")}</p>
        <p className="text-sm text-slate-500">{t("Al vencer, la pieza se libera sola.", "When it expires, the item is released automatically.")}</p>
        <input className={`${input} mt-2`} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} />
      </div>
      <button className={btnPrimary} disabled={busy} onClick={save}>{busy ? t("Guardando…", "Saving…") : t("Guardar", "Save")}</button>
      <CatalogFeed lang={lang} feedUrl={feedUrl} contactUrl={contactUrl} />
    </div>
  );
}

/** Fase 2: enlace del catálogo para Meta Commerce Manager (fuente de datos programada). */
function CatalogFeed({ lang, feedUrl, contactUrl }: { lang: Lang; feedUrl: string | null; contactUrl: string }) {
  const t = tr(lang);
  const router = useRouter();
  const [contact, setContact] = useState(contactUrl);
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try { await fn(); router.refresh(); } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); } finally { setBusy(false); }
  }
  return (
    <details className={card}>
      <summary className="cursor-pointer font-black">{t("Catálogo para Facebook e Instagram (avanzado)", "Facebook & Instagram catalog (advanced)")}</summary>
      <p className="mt-2 text-sm text-slate-600">{t("Enlace secreto que Meta lee para mostrar tus productos con precio publicado. Lo agotado o apartado sale «sin existencia». No incluye costos ni pisos. Marketplace personal no se actualiza con esto.", "Secret link Meta reads to show your products with listing price. Sold or held items show 'out of stock'. No costs or floors. Personal Marketplace isn't updated by this.")}</p>
      <label className="mt-2 block text-sm font-bold">{t("Enlace para que te escriban (wa.me o m.me)", "Contact link (wa.me or m.me)")}<input className={input} placeholder="https://wa.me/52…" value={contact} onChange={(e) => setContact(e.target.value)} /></label>
      {feedUrl && <p className="mt-2 break-all rounded-xl bg-slate-50 p-2 text-xs">{feedUrl}</p>}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button className={btnSecondary} disabled={busy} onClick={() => run(() => rotateResaleCatalogToken(contact || null))}>{feedUrl ? t("Cambiar enlace", "New link") : t("Crear enlace", "Create link")}</button>
        {feedUrl && <button className={btnSoft} disabled={busy} onClick={() => run(() => disableResaleCatalogFeed())}>{t("Apagar", "Turn off")}</button>}
      </div>
    </details>
  );
}
