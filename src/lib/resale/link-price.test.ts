// @vitest-environment node
import { describe, expect, it } from "vitest";
import { extractPriceFromHtml, readPriceFromLink } from "./link-price";

describe("extractPriceFromHtml", () => {
  it("lee el precio del JSON-LD de producto (tiendas tipo VTEX)", () => {
    const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Bolsa Shoulder Bag Coach Plaza","offers":{"@type":"AggregateOffer","lowPrice":3450,"highPrice":3450,"priceCurrency":"MXN"}}</script></head></html>`;
    expect(extractPriceFromHtml(html)).toEqual({ price: 3450, currency: "MXN", title: "Bolsa Shoulder Bag Coach Plaza" });
  });

  it("lee @graph y precios como texto", () => {
    const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["Product"],"name":"Tenis","offers":[{"price":"1,299.00","priceCurrency":"MXN"}]}]}</script>`;
    expect(extractPriceFromHtml(html)?.price).toBe(1299);
  });

  it("usa metas de producto si no hay JSON-LD", () => {
    const html = `<meta property="og:title" content="Perfume"><meta property="product:price:amount" content="2499.00"><meta property="product:price:currency" content="MXN">`;
    expect(extractPriceFromHtml(html)).toEqual({ price: 2499, currency: "MXN", title: "Perfume" });
  });

  it("sin precio devuelve null", () => {
    expect(extractPriceFromHtml("<html><body>Hola</body></html>")).toBeNull();
  });
});

describe("readPriceFromLink (seguridad)", () => {
  it("rechaza http, IPs y hosts internos sin descargar", async () => {
    expect(await readPriceFromLink("http://mx.coach.com/p")).toEqual({ ok: false, error: "URL_INVALIDA" });
    expect(await readPriceFromLink("https://127.0.0.1/p")).toEqual({ ok: false, error: "SITIO_NO_PERMITIDO" });
    expect(await readPriceFromLink("https://localhost/p")).toEqual({ ok: false, error: "SITIO_NO_PERMITIDO" });
    expect(await readPriceFromLink("https://169.254.169.254/latest")).toEqual({ ok: false, error: "SITIO_NO_PERMITIDO" });
    expect(await readPriceFromLink("no es url")).toEqual({ ok: false, error: "URL_INVALIDA" });
  });
});
