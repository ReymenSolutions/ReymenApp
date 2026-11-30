import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { WorkshopTabs } from "./WorkshopTabs";

const ids = ["panel", "quotes", "orders", "vehicles", "contacts", "inventory", "purchases", "cash", "settings"];
const tabs = ids.map((id) => ({ id, es: id, en: id }));

describe("Workshop main navigation", () => {
  it("lists every permitted section in order as a direct link", () => {
    render(<WorkshopTabs tabs={tabs} selected="quotes" lang="es" pending={2} />);
    expect(screen.getByRole("link", { name: "quotes2" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(ids.map((id) => `/portal/workshop?tab=${id}`));
  });
});
