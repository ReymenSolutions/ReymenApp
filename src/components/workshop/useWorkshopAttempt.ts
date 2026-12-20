"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { UserError } from "@/lib/user-error";

type Receipt = { id: string; label: string };
type Recover = (scope: string, key: string, target: string) => Promise<Receipt | null>;

export function attemptSlot(scope: string, kind: string, target: string) {
  return JSON.stringify(["workshop-v1", scope, kind, target]);
}

export async function claimAttempt(slot: string, previous?: string, separate = false) {
  const claim = () => {
    const current = localStorage.getItem(slot);
    if (!separate && previous !== undefined && current !== previous)
      throw new UserError("Otra pestaña cambió el intento. Recarga para revisar el resultado.");
    if (current && previous === undefined) return current;
    const key = crypto.randomUUID();
    localStorage.setItem(slot, key);
    return key;
  };
  return navigator.locks ? navigator.locks.request(slot, claim) : claim();
}

// El navegador solo conserva un UUID. Los importes y el resultado siempre vienen del servidor.
export function useWorkshopAttempt(scope: string, kind: string, target: string, recover: Recover) {
  const slot = attemptSlot(scope, kind, target);
  const [saved, setSaved] = useState<{ slot: string; key: string; receipt: Receipt }>();
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [checked, setChecked] = useState<string>();
  const checking = !!scope && checked !== slot;
  const active = useRef<{slot: string; key: string} | null>(null);
  useEffect(() => {
    if (!scope) return;
    let live = true;
    async function read() {
      try {
        const key = localStorage.getItem(slot);
        if (!key) { active.current=null; if (live) setSaved(undefined); return; }
        active.current = { slot, key };

        const receipt = await recover(scope, key, target);
        if (live) setSaved(receipt ? { slot, key, receipt } : undefined);
      } catch { if (live) setFailed(true); }
      finally { if (live) setChecked(slot); }
    }
    void read();
    return () => { live = false; };
  }, [scope, slot, target, recover, reload]);
  const receipt = saved?.slot === slot ? saved.receipt : undefined;
  async function begin(separate = false) {
    if (!scope) throw new UserError("La sesión cambió. Recarga antes de continuar.");
    const previous = active.current?.slot === slot ? active.current.key : undefined;
    const key = separate && previous ? await claimAttempt(slot, previous, true) : previous ?? await claimAttempt(slot);
    active.current = { slot, key };
    return key;
  }
  async function another() {
    if (!receipt || !saved) return;
    try {
      const key = await claimAttempt(slot, saved.key);
      active.current = { slot, key };
      setSaved(undefined);
    } catch { setFailed(true); }
  }
  function complete(key: string, result: Receipt) { setSaved({ slot, key, receipt: result }); }
  function retry() { setSaved(undefined); setChecked(undefined); setFailed(false); setReload(n => n + 1); }
  return { begin, complete, another, receipt, failed, retry, checking };
}

export function useRefreshSuccess() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!pending && message) toast.success(message);
  }, [pending, message]);
  return (text: string) => {
    setMessage("");
    start(() => { router.refresh(); setMessage(text); });
  };
}
