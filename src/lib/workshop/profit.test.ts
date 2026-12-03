import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { averagePurchaseCost, orderProfit } from "./profit";

const d = (v: string | number) => new Prisma.Decimal(v);
const day = (n: number) => new Date(Date.UTC(2026, 11, n));

describe("utilidad real por orden", () => {
  const purchases = [
    { partId: "balatas", cantidad: d(2), costoUnitarioNeto: d(300), createdAt: day(1) },
    { partId: "balatas", cantidad: d(2), costoUnitarioNeto: d(400), createdAt: day(5) },
  ];

  it("promedia solo las compras anteriores a la salida", () => {
    expect(averagePurchaseCost(purchases, "balatas", day(2))?.toFixed(2)).toBe("300.00");
    expect(averagePurchaseCost(purchases, "balatas", day(6))?.toFixed(2)).toBe("350.00");
    expect(averagePurchaseCost(purchases, "otra", day(6))).toBeNull();
  });

  it("valúa refacciones al costo de compra y no al estimado", () => {
    const r = orderProfit({
      items: [
        { tipo: "REFACCION", cantidad: d(1), importeNeto: d(900), costoUnitarioNeto: d(250) },
        { tipo: "MANO_DE_OBRA", cantidad: d(1), importeNeto: d(600), costoUnitarioNeto: d(200) },
      ],
      issues: [{ partId: "balatas", tipo: "SALIDA_ORDEN", cantidad: d(1), costoUnitarioNeto: d(250), createdAt: day(6) }],
      purchases,
    });
    expect(r.ingresoNeto.toFixed(2)).toBe("1500.00");
    expect(r.costoEstimado?.toFixed(2)).toBe("450.00");
    expect(r.utilidadEstimada?.toFixed(2)).toBe("1050.00");
    expect(r.costoRealRefacciones.toFixed(2)).toBe("350.00");
    expect(r.costoOtros.toFixed(2)).toBe("200.00");
    expect(r.utilidadReal.toFixed(2)).toBe("950.00");
    expect(r.salidasSinCompra).toBe(0);
  });

  it("resta devoluciones y avisa salidas sin compra o líneas sin costo", () => {
    const r = orderProfit({
      items: [
        { tipo: "REFACCION", cantidad: d(2), importeNeto: d(1000), costoUnitarioNeto: d(200) },
        { tipo: "SERVICIO", cantidad: d(1), importeNeto: d(300), costoUnitarioNeto: null },
      ],
      issues: [
        { partId: "filtro", tipo: "SALIDA_ORDEN", cantidad: d(2), costoUnitarioNeto: d(200), createdAt: day(3) },
        { partId: "filtro", tipo: "DEVOLUCION", cantidad: d(1), costoUnitarioNeto: d(200), createdAt: day(4) },
      ],
      purchases,
    });
    expect(r.costoEstimado).toBeNull();
    expect(r.utilidadEstimada).toBeNull();
    expect(r.costoRealRefacciones.toFixed(2)).toBe("200.00");
    expect(r.salidasSinCompra).toBe(1);
    expect(r.lineasSinCosto).toBe(1);
    expect(r.utilidadReal.toFixed(2)).toBe("1100.00");
  });

  it("una orden cancelada solo cuenta el importe acordado", () => {
    const r = orderProfit({
      items: [{ tipo: "MANO_DE_OBRA", cantidad: d(1), importeNeto: d(800), costoUnitarioNeto: d(0) }],
      issues: [], purchases: [], cancelada: true, importeCancelacion: d(150),
    });
    expect(r.ingresoNeto.toFixed(2)).toBe("150.00");
    expect(r.utilidadReal.toFixed(2)).toBe("150.00");
  });
});
