// @vitest-environment node
import ExcelJS from "exceljs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildResaleWorkbook } from "./excel-export";

describe("buildResaleWorkbook", () => {
  it("genera las 3 hojas con datos en amarillo, fórmulas en verde y foto", async () => {
    const photo = await sharp({ create: { width: 200, height: 200, channels: 3, background: { r: 200, g: 50, b: 80 } } }).jpeg().toBuffer();
    const buf = await buildResaleWorkbook([
      { date: new Date("2026-12-06T12:00:00Z"), title: "Set de 4 bálsamos labiales", unitCost: 162, salePrice: 349, bought: 1, sold: 0, photo: null },
      { date: new Date("2026-12-06T12:00:00Z"), title: "Bolsa Nolita 19 · Coach", unitCost: 2750, salePrice: 2999, bought: 1, sold: 1, photo },
    ], { orgName: "Jaidd Outlet", now: new Date("2026-12-11T18:00:00Z") });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Mis productos", "Resumen", "Cómo usarlo"]);

    const ws = wb.getWorksheet("Mis productos")!;
    expect(String(ws.getCell("A1").value)).toContain("Jaidd Outlet");
    expect(ws.getCell("C9").value).toBe("Bolsa Nolita 19 · Coach");
    expect(ws.getCell("D9").value).toBe(2750);
    expect(ws.getCell("E9").value).toBe(2999);
    expect(ws.getCell("I9").value).toBe(1);
    expect((ws.getCell("F9").value as { formula: string }).formula).toBe('IF(OR(D9="",E9=""),"",E9-D9)');
    expect((ws.getCell("K9").value as { formula: string }).formula).toBe('IF(OR(F9="",I9=""),"",F9*I9)');
    expect((ws.getCell("A5").value as { formula: string }).formula).toBe("SUMPRODUCT(D8:D67,H8:H67)");
    expect(ws.getCell("B8").value).toBe("Sin foto");
    expect(ws.getImages()).toHaveLength(1);
    expect((ws.getCell("D8").fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFFF3B0");
    expect((ws.getCell("F8").fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFDFF3E4");

    const rs = wb.getWorksheet("Resumen")!;
    expect(rs.getCell("B3").value).toBe(12);
    expect(rs.getCell("B4").value).toBe(2026);
    expect((rs.getCell("D9").value as { formula: string }).formula).toContain("SUMIFS('Mis productos'!$K$8:$K$67");
  });

  it("con más de 60 productos amplía todos los rangos", async () => {
    const rows = Array.from({ length: 75 }, (_, i) => ({ date: new Date("2026-12-01"), title: `P${i}`, unitCost: 10, salePrice: 20, bought: 1, sold: 0, photo: null }));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildResaleWorkbook(rows, { orgName: "X" })) as unknown as ExcelJS.Buffer);
    const ws = wb.getWorksheet("Mis productos")!;
    expect(ws.getCell("C82").value).toBe("P74");
    expect((ws.getCell("E5").value as { formula: string }).formula).toBe("SUM(K8:K82)");
    expect((wb.getWorksheet("Resumen")!.getCell("D7").value as { formula: string }).formula).toContain("$A$8:$A$82");
  });
});
