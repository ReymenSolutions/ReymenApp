import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CreateQuoteForm } from "./CreateQuoteForm";

const { save, push } = vi.hoisted(() => ({ save: vi.fn(), push: vi.fn() }));
vi.mock("@/actions/workshop", () => ({ createWorkshopQuote: save, recoverManualQuote: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

it("carries the vehicle and template through each step and opens the saved quote for sending", async () => {
  save.mockResolvedValue({ id: "saved" });
  render(<CreateQuoteForm scope="a" lang="es" vehicles={[{ id: "v", placas: "TEST", vin: null, kilometrajeActual: 0, marca: null, modelo: null, anio: null, customer: { name: null, phone: "" } }]} services={[{ id: "s", nameEs: "Servicio demo", nameEn: "Demo service", precioVentaNeto: "100.00", costoNeto: "40.00" }]} parts={[]} />);
  fireEvent.change(screen.getByRole("combobox", { name: "Vehículo" }), { target: { value: "v" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  fireEvent.change(screen.getByRole("combobox", { name: /Usar servicio con precio/ }), { target: { value: "s" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  expect(screen.getByRole("spinbutton", { name: "Precio unitario neto" })).toHaveValue(100);
  fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/portal/workshop?tab=quotes&view=mine&quoteId=saved"));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ creationKey: expect.any(String), vehicleId: "v", servicioTitulo: "Servicio demo" }));
});
