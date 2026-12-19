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
