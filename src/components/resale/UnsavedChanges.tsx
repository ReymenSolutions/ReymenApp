"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { tr, type Lang } from "@/lib/resale/labels";
import { btnPrimary, btnSoft } from "./ui";

type Entry = { save: () => Promise<boolean>; discard: () => void };
type Guard = {
  register: (id: string, entry: Entry | null) => void;
  leave: (next: () => void) => void;
  dirty: boolean;
  reviewing: boolean;
  review: (refresh: () => Promise<void>) => Promise<void>;
};
const Context = createContext<Guard | null>(null);

export function UnsavedChanges({ lang, children }: { lang: Lang; children: ReactNode }) {
  const entries = useRef(new Map<string, Entry>());
  const [reviews, setReviews] = useState(0);
  async function review(refresh: () => Promise<void>) {
    setReviews((n) => n + 1);
    try { await refresh(); }
    finally { setReviews((n) => n - 1); }
  }
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const t = tr(lang);
  const register = useCallback((id: string, entry: Entry | null) => {
    if (entry) entries.current.set(id, entry);
    else entries.current.delete(id);
    setDirty(entries.current.size > 0);
  }, []);
  const leave = useCallback((next: () => void) => {
    if (entries.current.size) setPending(() => next);
    else next();
  }, []);

  useEffect(() => {
    if (pending) dialog.current?.showModal();
    else dialog.current?.close();
  }, [pending]);

  useEffect(() => {
    let bypass = false;
    const route = location.pathname + location.search;
    const unload = (event: BeforeUnloadEvent) => {
      if (entries.current.size && !bypass) { event.preventDefault(); event.returnValue = ""; }
    };
    const click = (event: MouseEvent) => {
      const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target === "_blank" || link.hasAttribute("download") || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      if (!entries.current.size) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      leave(() => { bypass = true; location.assign(link.href); });
    };
    const pop = (event: PopStateEvent) => {
      if (bypass || event.state?.resaleGuardBase !== route) return;
      event.stopImmediatePropagation();
      if (!entries.current.size) {
        history.back();
        return;
      }
      history.pushState({ ...history.state, resaleGuard: route, resaleGuardBase: null }, "", location.href);
      leave(() => { bypass = true; history.go(-2); });
    };
    document.addEventListener("click", click, true);
    window.addEventListener("beforeunload", unload);
    window.addEventListener("popstate", pop, true);
    return () => {
      document.removeEventListener("click", click, true);
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("popstate", pop, true);
    };
  }, [leave]);

  useEffect(() => {
    const route = location.pathname + location.search;
    if (!dirty || history.state?.resaleGuard === route) return;
    history.replaceState({ ...history.state, resaleGuard: null, resaleGuardBase: route }, "", location.href);
    history.pushState({ ...history.state, resaleGuard: route, resaleGuardBase: null }, "", location.href);
  }, [dirty]);

  async function proceed(save: boolean) {
    if (!pending) return;
    setBusy(true);
    const next = pending;
    try {
      const forms = [...entries.current.values()];
      if (save) {
        for (const form of forms) {
          if (!(await form.save())) { setPending(null); return; }
        }
      } else {
        forms.forEach((form) => form.discard());
      }
      entries.current.clear();
      setPending(null);
      next();
    } finally { setBusy(false); }
  }

  return (
    <Context.Provider value={{ register, leave, dirty, reviewing: reviews > 0, review }}>
      {children}
      {pending && createPortal(
        <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); if (!busy) setPending(null); }} className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl p-4 shadow-xl backdrop:bg-black/40" aria-labelledby="unsaved-heading" data-testid="unsaved-changes">
          <p id="unsaved-heading" className="mb-3 text-lg font-black">{t("Tienes cambios sin guardar. ¿Guardar, salir sin guardar o seguir editando?", "You have unsaved changes. Save, leave without saving, or keep editing?")}</p>
          <div className="space-y-2">
            <button className={btnPrimary} disabled={busy} onClick={() => void proceed(true)}>{t("Guardar", "Save")}</button>
            <button className={btnSoft} disabled={busy} onClick={() => void proceed(false)}>{t("Salir sin guardar", "Leave without saving")}</button>
            <button className={btnSoft} disabled={busy} onClick={() => setPending(null)}>{t("Seguir editando", "Keep editing")}</button>
          </div>
        </dialog>, document.body)}
    </Context.Provider>
  );
}

export function useUnsavedForm(dirty: boolean, save: Entry["save"], discard: Entry["discard"]) {
  const guard = useContext(Context);
  const id = useId();
  const latest = useRef({ save, discard });
  useEffect(() => { latest.current = { save, discard }; }, [save, discard]);
  const register = guard?.register;
  useEffect(() => {
    register?.(id, dirty ? { save: () => latest.current.save(), discard: () => latest.current.discard() } : null);
    return () => register?.(id, null);
  }, [register, id, dirty]);
  return guard?.leave ?? ((next: () => void) => next());
}

export function useResaleHasUnsavedChanges() {
  return useContext(Context)?.dirty ?? false;
}

export function useResaleReview() {
  const guard = useContext(Context);
  return { reviewing: guard?.reviewing ?? false, review: guard?.review ?? ((refresh: () => Promise<void>) => refresh()) };
}
