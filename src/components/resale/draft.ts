const DRAFT_KEY = "reventa-alta-borrador";
export type WizardDraft = { at: number; step: string; title: string; brand: string; variant: string; description: string; condition: string | null; cost: string; extraCosts?: string; qty: number; minProfit: string; savedMinProfit: string; productId: string | null; productVersion?: number | null; link: string; newPrice: string; myList: string; myFloor: string; createKey: string; dupConfirmed: boolean };
const draftListeners = new Set<() => void>();
export function subscribeDraft(cb: () => void) {
  draftListeners.add(cb);
  const onStorage = (e: StorageEvent) => { if (e.key === DRAFT_KEY || e.key === null) cb(); };
  window.addEventListener("storage", onStorage);
  return () => { draftListeners.delete(cb); window.removeEventListener("storage", onStorage); };
}
export function readDraftRaw(): string | null { try { return window.localStorage.getItem(DRAFT_KEY); } catch { return null; } }
export function writeDraft(d: WizardDraft) { try { window.localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* sin almacenamiento: no pasa nada */ } }
export function clearDraft() { try { window.localStorage.removeItem(DRAFT_KEY); } catch { /* idem */ } draftListeners.forEach((f) => f()); }
export function parseDraft(raw: string | null): WizardDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as WizardDraft;
    // Más de 2 días: se descarta.
    if (!d || typeof d.at !== "number" || Date.now() - d.at > 2 * 86_400_000 || (!d.title && !d.productId)) return null;
    return { ...d, description: d.description ?? "", dupConfirmed: Boolean(d.dupConfirmed) };
  } catch { return null; }
}

export function clearResaleDraftForProduct(productId: string) {
  if (parseDraft(readDraftRaw())?.productId !== productId) return false;
  clearDraft();
  return true;
}
