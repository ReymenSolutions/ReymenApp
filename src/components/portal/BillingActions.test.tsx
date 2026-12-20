import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BillingActions } from "./BillingActions";
import { createCheckoutSession } from "@/actions/billing";

vi.mock("@/context/preferences", () => ({ usePreferences: () => ({ lang: "es" }) }));
vi.mock("@/actions/billing", () => ({ createCheckoutSession: vi.fn(), createBillingPortalSession: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const plans = [{ key: "professional", name: "Pro" }];

it("avisa del solapamiento y cancelar evita abrir un pago", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<BillingActions plans={plans} hasActiveSubscription={false} paidUntil="2030-01-01T12:00:00Z" />);
  expect(screen.getByText(/los días restantes no se suman/)).toHaveTextContent("2030");
  await userEvent.click(screen.getByRole("button", { name: /Contratar/ }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(createCheckoutSession).not.toHaveBeenCalled();
});

it("sin vigencia futura no muestra el aviso", () => {
  render(<BillingActions plans={plans} hasActiveSubscription={false} />);
  expect(screen.queryByText(/los días restantes/)).toBeNull();
});
