import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PriceSection } from "./PriceSection";
import { useResaleConflict } from "./ResaleConflictNotice";
import { UnsavedChanges } from "./UnsavedChanges";

vi.mock("@/actions/resale", () => ({}));
vi.mock("./useFreshRefresh", () => ({ useFreshRefresh: () => refresh }));
const refresh = vi.fn<() => Promise<void>>();

function ReviewStock() {
  const conflict = useResaleConflict();
  return <button onClick={conflict.review}>Ver nuevo</button>;
}

function product(version: number) {
  return <UnsavedChanges lang="es">
    <ReviewStock />
    <PriceSection lang="es" productId="p" version={version} condition="NUEVO" hasCost minProfitSet
      approved={{ listPrice: "1420", floorPrice: "1050", steps: [], isManual: true, profitAtList: null,
        profitAtFloor: null, approvedAt: "2026-12-19T12:00:00Z", overrideReason: null }}
      calc={{ newPriceReference: null, marketCeiling: null, profitableFloor: "1050", suggestedListPrice: null,
        suggestedFloorPrice: null, steps: [], confidence: "INSUFICIENTE", flags: [], costTotal: "900" }}
      evidence={[]} history={[]} />
  </UnsavedChanges>;
}

test("Ver nuevo espera la versión actual antes de dejar editar el precio", async () => {
  let finish!: () => void;
  refresh.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
  const { rerender } = render(product(1));
  const change = () => screen.getByRole("button", { name: "Cambiar precio" });
  fireEvent.click(screen.getByText("Ver nuevo"));
  expect(change()).toBeDisabled();
  rerender(product(2));
  await act(async () => finish());
  fireEvent.click(change());
  const confirm = screen.getByRole("checkbox", { name: /precio no está verificado/ });
  fireEvent.click(confirm);
  rerender(product(2));
  expect(confirm).toBeInTheDocument();
  expect(confirm).toBeChecked();
});
