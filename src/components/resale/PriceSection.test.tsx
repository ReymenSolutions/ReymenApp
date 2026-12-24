import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { ResaleProductRevision } from "@/lib/resale/revisions";
import { PriceSection } from "./PriceSection";
import { ProductRevisionReview } from "./ProductRevisionReview";
import { useResaleConflict } from "./ResaleConflictNotice";
import { UnsavedChanges } from "./UnsavedChanges";

vi.mock("@/actions/resale", () => ({
  reviewResaleProduct: (id: string) => reviewProduct(id),
}));
vi.mock("./useFreshRefresh", () => ({ useFreshRefresh: () => vi.fn() }));
const reviewProduct = vi.fn<(id: string) => Promise<ResaleProductRevision>>();
const current: ResaleProductRevision = {
  kind: "product", id: "p", version: 2, sku: "sku", title: "Bolsa", description: null,
  brand: null, model: null, variant: null, category: null, categoryKind: "ESTABLE", condition: "NUEVO_CON_ETIQUETA",
  defects: null, accessories: null, locationLabel: null, identificationConfirmed: true,
  status: "DISPONIBLE", deleted: false, quantity: 3, reserved: 0, list: "1500", floor: "1100",
  steps: [], cost: "900", extraCosts: "0", minProfit: "150",
};

function ReviewStock() {
  const conflict = useResaleConflict();
  return <>
    <button onClick={() => conflict.show(current)}>Mostrar conflicto</button>
    <button onClick={conflict.review}>Ver nuevo</button>
  </>;
}

function product(version: number) {
  return <UnsavedChanges lang="es">
    <ProductRevisionReview id="p" version={version} lang="es">
      <ReviewStock />
      <PriceSection lang="es" productId="p" version={version} condition="NUEVO" hasCost minProfitSet
        approved={{ listPrice: version === 1 ? "1420" : "1500", floorPrice: version === 1 ? "1050" : "1100",
          steps: [], isManual: true, profitAtList: null, profitAtFloor: null,
          approvedAt: "2026-12-19T12:00:00Z", overrideReason: null }}
        calc={{ newPriceReference: null, marketCeiling: null, profitableFloor: "1050", suggestedListPrice: null,
          suggestedFloorPrice: null, steps: [], confidence: "INSUFICIENTE", flags: [], costTotal: "900" }}
        evidence={[]} history={[]} />
    </ProductRevisionReview>
  </UnsavedChanges>;
}

test("Ver nuevo espera la versión actual antes de dejar editar el precio", async () => {
  let finish!: (product: ResaleProductRevision) => void;
  reviewProduct.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const { rerender } = render(product(1));
  const change = () => screen.getByRole("button", { name: "Cambiar precio" });

  fireEvent.click(screen.getByText("Mostrar conflicto"));
  fireEvent.click(screen.getByText("Ver nuevo"));
  expect(change()).toBeDisabled();
  await act(async () => finish(current));
  expect(change()).toBeDisabled();
  expect(screen.queryByText("Ya estás viendo lo nuevo")).not.toBeInTheDocument();

  rerender(product(2));
  expect(await screen.findByText("Ya estás viendo lo nuevo")).toBeInTheDocument();
  await waitFor(() => expect(change()).toBeEnabled());
  fireEvent.click(change());
  expect(screen.getByLabelText("Precio para publicar")).toHaveValue("1500");
  const confirm = screen.getByRole("checkbox", { name: /precio no está verificado/ });
  fireEvent.click(confirm);
  rerender(product(2));
  expect(confirm).toBeInTheDocument();
  expect(confirm).toBeChecked();
});
