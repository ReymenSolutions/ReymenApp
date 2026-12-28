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
  fireEvent.change(screen.getByRole("combobox", { name: /Usar servicio del catálogo/ }), { target: { value: "s" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  expect(screen.getByRole("spinbutton", { name: "Precio unitario neto" })).toHaveValue(100);
  fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/portal/workshop?tab=quotes&view=mine&quoteId=saved"));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ creationKey: expect.any(String), vehicleId: "v", servicioTitulo: "Servicio demo" }));
});

it("conserva la captura al detectar otra cotización", async () => {
  save.mockResolvedValue({id:"original",conflict:true});
  push.mockClear();
  render(<CreateQuoteForm scope="a" requestId="r" requestVersion={new Date(0).toISOString()} initialVehicleId="v" lang="es"
    vehicles={[{id:"v",placas:"TEST",vin:null,kilometrajeActual:0,marca:null,modelo:null,anio:null,customer:{name:null,phone:""}}]}
    services={[{id:"s",nameEs:"Servicio demo",nameEn:"Demo",precioVentaNeto:"150",costoNeto:"40"}]} parts={[]}/>);
  fireEvent.click(screen.getByRole("button",{name:"Continuar"}));
  fireEvent.change(screen.getByRole("combobox",{name:/Usar servicio/}),{target:{value:"s"}});
  fireEvent.click(screen.getByRole("button",{name:"Continuar"}));
  fireEvent.click(screen.getByRole("button",{name:"Guardar borrador"}));
  expect(await screen.findByRole("link",{name:"Comparar en otra pestaña"})).toHaveAttribute("target","_blank");
  expect(screen.getByLabelText("Precio unitario neto")).toHaveValue(150);
  expect(push).not.toHaveBeenCalled();
});

it("ofrece servicios sin precio y exige escribirlo antes de guardar", async () => {
  save.mockClear().mockResolvedValue({ id: "caso" });
  render(<CreateQuoteForm scope="caso" lang="es" vehicles={[{ id: "v", placas: "TEST", vin: null, kilometrajeActual: 0, marca: null, modelo: null, anio: null, customer: { name: null, phone: "" } }]} services={[{ id: "s", nameEs: "Frenos", nameEn: "Brakes", precioVentaNeto: "", costoNeto: "" }]} parts={[]} />);
  fireEvent.change(screen.getByRole("combobox", { name: "Vehículo" }), { target: { value: "v" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  expect(screen.getByRole("option", { name: "Frenos · Precio por definir" })).toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox", { name: /Usar servicio del catálogo/ }), { target: { value: "s" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  const price = screen.getByRole("spinbutton", { name: "Precio unitario neto" });
  expect(price).toHaveValue(null);
  expect(price).toBeInvalid();
  fireEvent.change(price, { target: { value: "850" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ concepto: "Frenos", precioUnitarioNeto: "850" })] })));
});
