import { cleanup, renderHook, act, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useWorkshopAttempt, claimAttempt, attemptSlot } from "./useWorkshopAttempt";

afterEach(() => { cleanup(); localStorage.clear(); });

it("recupera la compra tras perder la respuesta y reserva otra clave solo a petición", async () => {
  const recover = vi.fn(async () => ({ id: "1", label: "Registrada" }));
  const open = () => renderHook(() => useWorkshopAttempt("A", "purchase", "", recover));
  const first = open();
  const [key, retry] = await Promise.all([first.result.current.begin(), first.result.current.begin()]);
  expect(key).toBe(retry);
  first.unmount();
  const tab = open();
  await waitFor(() => expect(tab.result.current.receipt?.id).toBe("1"));
  expect(recover).toHaveBeenCalledWith("A", key, "");
  await act(() => tab.result.current.another());
  expect(await tab.result.current.begin()).not.toBe(key);
  await expect(claimAttempt(attemptSlot("A", "purchase", ""),key)).rejects.toThrow("pestaña");
});

it("separa recibos por persona, organización, orden y operación", async () => {
  const slots = [["a","1","payment","x"],["a","2","payment","x"],["b","1","payment","x"],["a","1","payment","y"],["a","1","purchase","x"]];
  const keys = await Promise.all(slots.map(([org,user,kind,target]) => claimAttempt(attemptSlot(JSON.stringify([org,user]),kind,target))));
  expect(new Set(keys).size).toBe(5);
});

it.each(["purchase","quote"])("conserva la clave de %s hasta elegir otra captura",async kind=>{
  const recover=vi.fn(async()=>null);
  const tab=()=>renderHook(()=>useWorkshopAttempt("A",kind,"",recover));
  const a=tab(), b=tab();
  const key=await a.result.current.begin();
  expect(await b.result.current.begin()).toBe(key);
  expect(await b.result.current.begin()).toBe(key);
  const next=await b.result.current.begin(true);
  expect(next).not.toBe(key);
  expect(await b.result.current.begin()).toBe(next);
  expect(await a.result.current.begin()).toBe(key);
});

it("al reintentar descarta el recibo del abono anterior si cambió en otra pestaña",async()=>{
  const key=await claimAttempt(attemptSlot("A","payment","order"));
  const recover=vi.fn(async (_scope:string,attempt:string)=>attempt===key?{id:"a",label:"Abono A"}:null);
  const open=()=>renderHook(()=>useWorkshopAttempt("A","payment","order",recover));
  const a=open(), b=open();
  await waitFor(()=>expect(b.result.current.receipt?.id).toBe("a"));
  await act(()=>a.result.current.another());
  await act(()=>b.result.current.another());
  expect(b.result.current.failed).toBe(true);
  act(()=>b.result.current.retry());
  await waitFor(()=>expect(b.result.current.checking).toBe(false));
  expect(b.result.current.receipt).toBeUndefined();
  expect(await b.result.current.begin()).toBe(await a.result.current.begin());
});

it("espera el resultado antes de permitir la captura en otra organización",async()=>{
  await claimAttempt(attemptSlot("B","quote",""));
  let finish!:(value:null)=>void;
  const recover=vi.fn(()=>new Promise<null>(resolve=>{finish=resolve;}));
  const tab=renderHook(scope=>useWorkshopAttempt(scope,"quote","",recover),{initialProps:"A"});
  tab.rerender("B");
  expect(tab.result.current.checking).toBe(true);
  await act(async()=>finish(null));
  expect(tab.result.current.checking).toBe(false);
});
