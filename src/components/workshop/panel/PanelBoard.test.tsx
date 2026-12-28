import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Board } from "@/lib/workshop/panel-board";
import { PanelBoard } from "./PanelBoard";

const mocks = vi.hoisted(() => ({ step: "", advance: vi.fn(), review: vi.fn(), refresh: vi.fn() }));
vi.mock("@/actions/workshop", () => ({ advanceWorkshopOrder: mocks.advance, reviewWorkshopPayment: mocks.review, toggleWorkshopCash: vi.fn(), postponeWorkshopCollection: vi.fn(), recordWorkshopOrderPayment: vi.fn(), approveWorkshopQuote: vi.fn(), convertWorkshopQuote: vi.fn(), recoverWorkshopPayment: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }), useSearchParams: () => new URLSearchParams(mocks.step ? { do: mocks.step } : {}) }));

const car = { car: "Nissan Versa 2020", plate: "ABC123", customer: "Ana" };
const board: Board = {
  webAppointments: 0, quote: { count: 0, requests: 0, rows: [] }, approve: { count: 2, expiring: 1, rows: [] },
  shop: { count: 1, rows: [{ ...car, id: "o1", folio: "WO-1", detail: "Frenos", stage: 1, missing: null, version: "v1", href: "/orden" }] },
  collect: { count: 1, notices: 1, rows: [{ ...car, id: "o2", quoteId: "q2", folio: "WO-2", balance: "500.00", ready: true, hoursReady: 2, late: false, due: false, href: "/orden", notices: [{ id: "n1", amount: "200.00", method: "EFECTIVO", advance: false, at: "2026-12-23T10:00:00.000Z", by: "Beto" }] }] },
  recent: [], incomeToday: "0", cash: { open: true, overdue: false, openedAt: "" },
};
const show = (step = "") => { mocks.step = step; return render(<PanelBoard board={board} es scope="a" timezone="America/Monterrey" now="2026-12-23T12:00:00.000Z" />); };
beforeEach(() => { vi.clearAllMocks(); });

it("ofrece las cinco acciones con sus pendientes", () => {
  show();
  expect(screen.getByRole("button", { name: /Recibir un auto/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /Cotizar.*Sin pendientes/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /Autorizaciones.*2.*1 por vencer/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /Cobrar y entregar.*1 pago por revisar/ })).toBeVisible();
});

it("avanza la orden con la versión que se está viendo", async () => {
  mocks.advance.mockResolvedValue(undefined);
  show("taller");
  fireEvent.click(screen.getByRole("button", { name: "Iniciar reparación" }));
  await waitFor(() => expect(mocks.advance).toHaveBeenCalledWith("o1", "EN_REPARACION", "v1"));
});

it("pide un segundo toque antes de descartar un aviso de pago", async () => {
  mocks.review.mockResolvedValue(undefined);
  show("cobrar");
  expect(screen.queryByRole("button", { name: "Cobrar" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "No llegó el dinero" }));
  expect(mocks.review).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Quitar el aviso" }));
  await waitFor(() => expect(mocks.review).toHaveBeenCalledWith("n1", false));
});
