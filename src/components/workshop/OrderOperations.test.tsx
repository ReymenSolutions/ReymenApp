import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OrderOperations } from "./OrderOperations";

const mocks = vi.hoisted(() => ({ save: vi.fn(), advance: vi.fn(), recover: vi.fn() }));
vi.mock("@/actions/workshop", () => ({ saveWorkshopReception: mocks.save, advanceWorkshopOrder: mocks.advance, recoverWorkshopPayment: mocks.recover }));
vi.mock("next/navigation", () => ({useRouter: () => ({refresh: vi.fn()})}));

it("conserva B mientras hay error y bloquea el avance hasta guardar", async () => {
  const version = new Date(0).toISOString();
  render(<OrderOperations folio="WO" scope="a" quoteId="q" version={version} id="o" estado="DIAGNOSTICO" kilometrajeIngreso={1} nivelCombustible="medio" fallaReportada="Falla" diagnostico="A" checklist={{}} canManageFinancials={false} lang="es"/>);
  mocks.save.mockRejectedValueOnce(Error("red"));
  const field = screen.getByLabelText(/Qué encontraste/);
  const start = screen.getByRole("button",{name:"Iniciar reparación"});
  fireEvent.change(field,{target:{value:"B"}});
  expect(start).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Guardar datos del vehículo"}));
  await waitFor(() => expect(field).toBeEnabled());
  expect(field).toHaveValue("B");
  expect(start).toBeDisabled();
  expect(mocks.save).toHaveBeenCalledWith("o",expect.objectContaining({diagnostico:"B",version}));
  expect(mocks.advance).not.toHaveBeenCalled();
});
