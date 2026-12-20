import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { WorkshopPartPicker } from "./WorkshopPartPicker";
const find = vi.hoisted(() => vi.fn());
vi.mock("@/actions/workshop", () => ({ searchWorkshopParts: find }));
it("conserva la selección al paginar y buscar por código",async () => {
  const parts = Array.from({length:21},(_,n)=>({id:"id"+n,sku:"sku"+n,nombre:"Pieza",unidad:"pza",costoNeto:"1",precioVentaNeto:"2"}));
  find.mockResolvedValueOnce([parts[20]]).mockResolvedValueOnce([]);
  render(<WorkshopPartPicker initial={parts} value="id0" label="Pieza" es onSelect={vi.fn()}/>);
  fireEvent.click(screen.getByText("Siguiente"));
  await screen.findByText("Página 2");
  expect(find).toHaveBeenCalledWith("",2);
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"ABCD"}});
  fireEvent.click(screen.getByText("Buscar pieza"));
  await screen.findByText("Sin resultados");
  expect(find).toHaveBeenCalledWith("ABCD",1);
  expect(screen.getByRole("combobox")).toHaveValue("id0");
});
