import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { WorkshopPeriodFilters } from "./WorkshopPeriodFilters";

it("keeps the active quote filters when switching or clearing a date period", () => {
  render(<WorkshopPeriodFilters lang="en" params={{ tab: "quotes", view: "mine", status: "APROBADA", q: "ABC", p: "7d" }} fromDay="2026-11-30" toDay="2026-11-30" />);
  const links = screen.getAllByRole("link");
  const current = links.find((link) => link.getAttribute("aria-current") === "true");
  expect(current).toHaveTextContent("7 days");

  const params = (link: HTMLElement) => new URL(link.getAttribute("href")!, "http://localhost").searchParams;
  const custom = params(screen.getByRole("link", { name: "Range" }));
  expect(Object.fromEntries(custom)).toEqual({
    tab: "quotes", view: "mine", status: "APROBADA", q: "ABC",
    p: "custom", from: "2026-11-30", to: "2026-11-30",
  });
  expect(Object.fromEntries(params(screen.getByRole("link", { name: "All dates" })))).toEqual({
    tab: "quotes", view: "mine", status: "APROBADA", q: "ABC",
  });
});
