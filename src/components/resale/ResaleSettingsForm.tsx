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
        <p className="text-2xl font-black leading-tight">{t("Ganancia mínima general", "General minimum profit")}</p>
        <p className="mt-1 text-sm text-slate-500">{t("Lo menos que quieres ganar por pieza cuando no pones otra cantidad en el producto. Con esto Reymen calcula el mínimo que aceptas con el costo, los gastos y la ganancia. Nunca se le muestra al cliente.", "The least you want to make per item when a product has no amount of its own. Reymen uses it for the lowest you accept from your cost, extras and profit. Never shown to customers.")}</p>
        <p className="mt-1 text-sm text-slate-500">{t("¿Una pieza deja menos o más? Ponle su propia ganancia al agregarla o en «Corregir datos».", "Some items make less or more? Set their own minimum when adding them or in “Edit details”.")}</p>
        <input className={`${bigInput} mt-3`} inputMode="decimal" placeholder="$" value={profit} onChange={(e) => setProfit(e.target.value)} />
      </div>
      <div className={card}>
        <p className="font-black">{t("¿Cuántas horas le guardas una pieza a un cliente que la apartó?", "How many hours do you hold an item for a customer?")}</p>
        <p className="text-sm text-slate-500">{t("Apartar es guardarle la pieza a alguien que dijo que la compra. Mientras está apartada no se le ofrece a nadie más. Si no pasa por ella en ese tiempo, vuelve a estar disponible sola. Ejemplo: 24 = un día.", "Holding means saving an item for someone who said they'll buy it. While held, it isn't offered to anyone else. If they don't pick it up in time, it becomes available again. Example: 24 = one day.")}</p>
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
      <p className="mt-2 text-sm text-slate-600">{t("Enlace secreto que Meta lee para mostrar tus productos con precio publicado. Lo agotado o apartado sale «sin existencia». No incluye costos ni precios mínimos. Marketplace personal no se actualiza con esto.", "Secret link Meta reads to show your products with listing price. Sold or held items show 'out of stock'. No costs or floors. Personal Marketplace isn't updated by this.")}</p>
      <label className="mt-2 block text-sm font-bold">{t("Enlace para que te escriban (wa.me o m.me)", "Contact link (wa.me or m.me)")}<input className={input} placeholder="https://wa.me/52…" value={contact} onChange={(e) => setContact(e.target.value)} /></label>
      {feedUrl && <p className="mt-2 break-all rounded-xl bg-slate-50 p-2 text-xs">{feedUrl}</p>}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button className={btnSecondary} disabled={busy} onClick={() => run(() => rotateResaleCatalogToken(contact || null))}>{feedUrl ? t("Cambiar enlace", "New link") : t("Crear enlace", "Create link")}</button>
        {feedUrl && <button className={btnSoft} disabled={busy} onClick={() => run(() => disableResaleCatalogFeed())}>{t("Apagar", "Turn off")}</button>}
      </div>
    </details>
  );
}
