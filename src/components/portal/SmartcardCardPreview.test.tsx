import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SmartcardCardPreview } from "./SmartcardCardPreview";

const product = { id: "p1", ref: null, title: "Sérum C", subtitle: "30 ml · Vitamina C", priceLabel: "$890", imageUrl: null, url: "https://x", sortOrder: 0 };
const green = { primary: "#1B4332", accent: "#D4A373", dark: false, background: null };

describe("SmartcardCardPreview", () => {
  it("replica la tarjeta pública: nombre, contacto, links y productos con características", () => {
    render(
      <SmartcardCardPreview
        lang="es"
        tokens={green}
        data={{ displayName: "Lonier Skin", jobTitle: "Premium Skincare México", whatsapp: "5512345678" }}
        links={[{ id: "l1", title: "Compra Aquí", icon: "mercadolibre" }]}
        products={[product]}
      />
    );
    expect(screen.getByText("Lonier Skin")).toBeVisible();
    expect(screen.getByText("Premium Skincare México")).toBeVisible();
    expect(screen.getByText("WhatsApp")).toBeVisible();
    expect(screen.getByText("Guardar contacto")).toBeVisible();
    expect(screen.getByText("Compra Aquí")).toBeVisible();
    expect(screen.getByText("$890")).toBeVisible();
    expect(screen.getByText("30 ml · Vitamina C")).toBeVisible();
  });
  it("diseño premium: fondo plano de la variante y el acento en el botón, con texto de mejor contraste", () => {
    const { container } = render(<SmartcardCardPreview lang="en" tokens={green} data={{ displayName: "" }} links={[]} products={[]} />);
    expect(screen.getByText("Your name")).toBeVisible();
    expect(container.querySelector("[style*='background: rgb(245, 242, 237)']")).not.toBeNull();
    expect(screen.getByText("Save contact").parentElement).toHaveStyle({ background: "#D4A373" });
    expect(screen.getByText("Saves to your phone in one tap")).toBeVisible();
  });
  it("con tema oscuro usa el fondo #1A1A1A", () => {
    const { container } = render(<SmartcardCardPreview lang="es" tokens={{ primary: "#FFFFFF", accent: "#22D3EE", dark: true, background: null }} data={{ displayName: "X" }} links={[]} products={[]} />);
    expect(container.querySelector("[style*='background: rgb(26, 26, 26)']")).not.toBeNull();
  });
  it("muestra el subtítulo del enlace o, en reseñas, estrellas decorativas", () => {
    const { container } = render(<SmartcardCardPreview lang="es" tokens={green} data={{ displayName: "X" }} links={[{ id: "a", title: "Catálogo", icon: "shopping", subtitle: "Ver lista y precios" }, { id: "b", title: "Reseña", icon: "reviews" }]} products={[]} />);
    expect(screen.getByText("Ver lista y precios")).toBeVisible();
    expect(container.querySelectorAll("svg.lucide-star").length).toBeGreaterThanOrEqual(5);
  });
  it("con fondo propio pinta ese color como fondo de la tarjeta", () => {
    const { container } = render(<SmartcardCardPreview lang="es" tokens={{ primary: "#1B4332", accent: "#D4A373", dark: false, background: "#EAD5C5" }} data={{ displayName: "X" }} links={[]} products={[]} />);
    expect(container.querySelector("[style*='background: rgb(234, 213, 197)']")).not.toBeNull();
  });
  it("con el tema Taller Wolf usa su plantilla: botones con contorno rojo, llamada principal y «Cómo llegar»", () => {
    render(
      <SmartcardCardPreview
        lang="es"
        tokens={{ primary: "#FFFFFF", accent: "#E11D2E", dark: true, background: null, layout: "wolf" }}
        data={{ displayName: "Taller Wolf", phone: "1", whatsapp: "1", email: "a@b.c", website: "https://tallerwolf.com", address: "Monterrey" }}
        links={[{ id: "a", title: "Cotizar servicio", icon: "document", subtitle: "Obtén una cotización" }, { id: "b", title: "Agenda tu cita", icon: "calendar", subtitle: "Programa fecha y hora" }]}
        products={[]}
      />
    );
    expect(screen.getByText("Toca el lobo • Visita nuestra web")).toBeVisible();
    expect(screen.getByText(/v2\.1\.0/)).toBeVisible();
    expect(document.querySelector("img[src=\"/taller-wolf-lobo.webp\"]")).not.toBeNull();
    for (const label of ["Llamar", "WhatsApp", "Correo"]) expect(screen.getByText(label).parentElement).toHaveStyle({ border: "1px solid #E11D2E", background: "#1C1C21" });
    expect(screen.getByText("Cotizar servicio")).toBeVisible();
    expect(screen.getByText("Programa fecha y hora")).toBeVisible();
    expect(screen.getByText("Cómo llegar")).toBeVisible();
    expect(screen.queryByText("REYMEN")).toBeNull();
  });
});
