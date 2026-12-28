import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { WorkshopTabs } from "./WorkshopTabs";

const ids = ["panel", "quotes", "orders", "vehicles", "contacts", "inventory", "purchases", "cash", "settings"];
const tabs = ids.map((id) => ({ id, es: id, en: id }));

describe("Workshop main navigation", () => {
  it("en el celular un menú y en pantalla grande la barra: las dos con todas las secciones permitidas, en orden", () => {
    const { container } = render(<WorkshopTabs tabs={tabs} selected="quotes" lang="es" pending={2} />);
    const hrefs = (root: Element) => [...root.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    const expected = ids.map((id) => `/portal/workshop?tab=${id}`);
    const menu = container.querySelector("details")!, bar = container.querySelector("nav > div")!;
    expect(hrefs(menu)).toEqual(expected);
    expect(hrefs(bar)).toEqual(expected);
    for (const root of [menu, bar]) expect(root.querySelector('[aria-current="page"]')).toHaveTextContent("quotes2");
    expect(menu.querySelector("summary")).toHaveTextContent("2 por atender");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
