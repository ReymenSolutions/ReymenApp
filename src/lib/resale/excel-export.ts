// Solo servidor. Exporta Reventa a un Excel con el mismo formato de la hoja «Control de reventa» que usaba la
// vendedora: «Mis productos» (amarillas = datos, verdes = fórmulas), «Resumen» del mes y «Cómo usarlo».
// Los datos salen de Reymen (costos, ventas confirmadas, existencias); las fórmulas quedan vivas en el archivo.
// Lo que se cambie en el Excel NO regresa a Reymen.

import ExcelJS from "exceljs";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";

const C = { wine: "FF7B1E3B", pink: "FFFCE7F0", yellow: "FFFFF3B0", green: "FFDFF3E4", rank: "FFA63D63", cream: "FFFFF9F2", grey: "FF555555", white: "FFFFFFFF" };
const MONEY = '"$"#,##0';
const FIRST = 8;
const MIN_ROWS = 60;

const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin: Partial<ExcelJS.Borders> = { top: { style: "thin", color: { argb: "FFD9D9D9" } }, left: { style: "thin", color: { argb: "FFD9D9D9" } }, bottom: { style: "thin", color: { argb: "FFD9D9D9" } }, right: { style: "thin", color: { argb: "FFD9D9D9" } } };

export type ExportRow = {
  date: Date;
  title: string;
  unitCost: number | null;
  salePrice: number | null;
  bought: number;
  sold: number;
  photo: Buffer | null;
};

/** Datos de la organización: un renglón por producto (no borrado). */
export async function loadExportRows(organizationId: string): Promise<ExportRow[]> {
  const products = await prisma.resaleProduct.findMany({
    where: { organizationId, deletedAt: null },
    orderBy: { createdAt: "asc" },
    include: {
      prices: { where: { supersededAt: null }, select: { listPrice: true }, take: 1 },
      photos: { where: { isCover: true }, select: { bytes: true }, take: 1 },
      saleItems: { where: { sale: { status: "CONFIRMADA" } }, select: { quantity: true, unitPrice: true } },
    },
  });
  const rows: ExportRow[] = [];
  for (const p of products) {
    const sold = p.saleItems.reduce((n, i) => n + i.quantity, 0);
    const revenue = p.saleItems.reduce((n, i) => n + Number(i.unitPrice) * i.quantity, 0);
    // Precio de venta: el promedio REAL de lo vendido; si no se ha vendido, el precio publicado aprobado.
    const salePrice = sold > 0 ? Math.round((revenue / sold) * 100) / 100 : p.prices[0] ? Number(p.prices[0].listPrice) : null;
    let photo: Buffer | null = null;
    if (p.photos[0]) {
      try { photo = await sharp(Buffer.from(p.photos[0].bytes)).resize({ width: 140, height: 140, fit: "cover" }).jpeg({ quality: 72 }).toBuffer(); } catch { photo = null; }
    }
    rows.push({
      date: p.createdAt,
      title: [p.title, p.brand && !p.title.toLowerCase().includes(p.brand.toLowerCase()) ? p.brand : null, p.variant].filter(Boolean).join(" · "),
      unitCost: p.unitCost === null ? null : Number(p.unitCost) + Number(p.extraCosts),
      salePrice,
      // «Compré» = lo que hay + lo vendido, así «Me quedan» = existencia actual en Reymen.
      bought: p.quantityOnHand + sold,
      sold,
      photo,
    });
  }
  return rows;
}

export async function buildResaleWorkbook(rows: ExportRow[], opts: { orgName: string; now?: Date } = { orgName: "" }): Promise<Buffer> {
  const now = opts.now ?? new Date();
  const local = new Date(now.toLocaleString("en-US", { timeZone: "America/Monterrey" }));
  const wb = new ExcelJS.Workbook();
  wb.creator = "Reymen Reventa";
  wb.created = now;
  const last = FIRST + Math.max(rows.length, MIN_ROWS) - 1;
  const R = (col: string) => `${col}${FIRST}:${col}${last}`;
  const P = (col: string) => `'Mis productos'!$${col}$${FIRST}:$${col}$${last}`;

  // ───────── Mis productos ─────────
  const ws = wb.addWorksheet("Mis productos", { views: [{ state: "frozen", ySplit: 7 }] });
  const widths = { A: 13, B: 18, C: 36, D: 16, E: 16, F: 17, G: 12, H: 11, I: 11, J: 12, K: 17, L: 2, M: 2, N: 2 };
  for (const [k, w] of Object.entries(widths)) ws.getColumn(k).width = w;
  for (const k of ["L", "M", "N"]) ws.getColumn(k).hidden = true;

  ws.mergeCells("A1:K1");
  Object.assign(ws.getCell("A1"), { value: `Control de reventa${opts.orgName ? ` · ${opts.orgName}` : ""}` });
  ws.getCell("A1").style = { font: { bold: true, size: 20, color: { argb: C.white } }, fill: fill(C.wine), alignment: { vertical: "middle" } };
  ws.getRow(1).height = 38;
  ws.mergeCells("A2:K2");
  ws.getCell("A2").value = `Exportado de Reymen Reventa el ${local.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })}. Amarillas = datos, verdes = se calculan solas. Lo que cambies aquí no se sube a Reymen.`;
  ws.getCell("A2").style = { font: { bold: true, size: 12, color: { argb: C.wine } }, fill: fill(C.pink), alignment: { wrapText: true, vertical: "middle" } };
  ws.getRow(2).height = 32;
  ws.getRow(3).height = 8;

  const kpis: [string, string, string, string][] = [
    ["A4:B4", "Total invertido", "A5:B5", `SUMPRODUCT(${R("D")},${R("H")})`],
    ["C4:D4", "Total vendido", "C5:D5", `SUMPRODUCT(${R("E")},${R("I")})`],
    ["E4:G4", "Ganancia total", "E5:G5", `SUM(${R("K")})`],
    ["H4:I4", "Piezas vendidas", "H5:I5", `SUM(${R("I")})`],
    ["J4:K4", "Piezas que me quedan", "J5:K5", `SUM(${R("J")})`],
  ];
  for (const [h, label, v, formula] of kpis) {
    ws.mergeCells(h);
    ws.mergeCells(v);
    const hc = ws.getCell(h.split(":")[0]);
    hc.value = label;
    hc.style = { font: { bold: true, color: { argb: C.white } }, fill: fill(C.wine), alignment: { horizontal: "center", vertical: "middle" } };
    const vc = ws.getCell(v.split(":")[0]);
    vc.value = { formula };
    vc.style = { font: { bold: true, size: 16, color: { argb: C.wine } }, fill: fill(C.pink), alignment: { horizontal: "center", vertical: "middle" }, numFmt: label.startsWith("Piezas") ? "0" : MONEY, border: thin };
  }
  ws.getRow(4).height = 22;
  ws.getRow(5).height = 30;
  ws.mergeCells("A6:K6");
  ws.getCell("A6").value = "El «Precio de venta» es el promedio REAL al que se vendió; si aún no se vende, es el precio publicado en Reymen.";
  ws.getCell("A6").style = { font: { size: 11, color: { argb: C.grey } } };
  ws.getRow(6).height = 22;

  const headers = ["Fecha de\ncompra", "Foto", "Producto", "¿Cuánto me\ncostó?", "Precio de\nventa", "Ganancia por\npieza", "Margen", "¿Cuántos\ncompré?", "¿Cuántos\nvendí?", "Me quedan", "Ganancia\ntotal"];
  headers.forEach((h, i) => {
    const c = ws.getRow(7).getCell(i + 1);
    c.value = h;
    c.style = { font: { bold: true, size: 12, color: { argb: C.white } }, fill: fill(C.wine), alignment: { horizontal: "center", vertical: "middle", wrapText: true }, border: thin };
  });
  ws.getRow(7).height = 44;

  const month = `Resumen!$B$3`;
  const year = `Resumen!$B$4`;
  for (let r = FIRST; r <= last; r++) {
    const d = rows[r - FIRST];
    const row = ws.getRow(r);
    row.height = d?.photo ? 78 : 30;
    const input = (col: number, value: ExcelJS.CellValue, numFmt?: string, align: "center" | "left" = "center") => {
      const c = row.getCell(col);
      c.value = value;
      c.style = { font: { size: 12 }, fill: fill(C.yellow), alignment: { horizontal: align, vertical: "middle", wrapText: true }, border: thin, ...(numFmt ? { numFmt } : {}) };
    };
    const calc = (col: number, formula: string, numFmt?: string) => {
      const c = row.getCell(col);
      c.value = { formula };
      c.style = { font: { bold: true, size: 12 }, fill: fill(C.green), alignment: { horizontal: "center", vertical: "middle" }, border: thin, ...(numFmt ? { numFmt } : {}) };
    };
    input(1, d ? d.date : null, "dd/mm/yyyy");
    input(2, d && !d.photo ? "Sin foto" : null);
    input(3, d ? d.title : null, undefined, "left");
    input(4, d?.unitCost ?? null, MONEY);
    input(5, d?.salePrice ?? null, MONEY);
    // Solo números positivos en costo, precio y piezas (como la hoja original).
    for (const col of [4, 5]) row.getCell(col).dataValidation = { type: "decimal", operator: "greaterThanOrEqual", formulae: [0], allowBlank: true };
    for (const col of [8, 9]) row.getCell(col).dataValidation = { type: "whole", operator: "greaterThanOrEqual", formulae: [0], allowBlank: true };
    calc(6, `IF(OR(D${r}="",E${r}=""),"",E${r}-D${r})`, MONEY);
    calc(7, `IF(OR(F${r}="",E${r}="",E${r}=0),"",F${r}/E${r})`, "0%");
    input(8, d ? d.bought : null);
    input(9, d ? d.sold : null);
    calc(10, `IF(H${r}="","",H${r}-IF(I${r}="",0,I${r}))`);
    calc(11, `IF(OR(F${r}="",I${r}=""),"",F${r}*I${r})`, MONEY);
    // Columnas ocultas de apoyo para el Resumen (ganancia, piezas y margen del mes elegido; desempate por fila).
    row.getCell(12).value = { formula: `IF(OR(K${r}="",K${r}<=0,A${r}="",MONTH(A${r})<>${month},YEAR(A${r})<>${year}),"",K${r}+ROW()/1000000)` };
    row.getCell(13).value = { formula: `IF(OR(I${r}="",I${r}<=0,A${r}="",MONTH(A${r})<>${month},YEAR(A${r})<>${year}),"",I${r}+ROW()/1000000)` };
    row.getCell(14).value = { formula: `IF(OR(G${r}="",I${r}="",I${r}<=0,A${r}="",MONTH(A${r})<>${month},YEAR(A${r})<>${year}),"",G${r}+ROW()/1000000)` };
    if (d?.photo) {
      const imageId = wb.addImage({ buffer: d.photo as unknown as ExcelJS.Buffer, extension: "jpeg" });
      ws.addImage(imageId, { tl: { col: 1.15, row: r - 1 + 0.08 }, ext: { width: 96, height: 96 }, editAs: "oneCell" });
    }
  }

  // ───────── Resumen ─────────
  const rs = wb.addWorksheet("Resumen");
  for (const [k, w] of Object.entries({ A: 16, B: 38, C: 16, D: 20, E: 16 })) rs.getColumn(k).width = w;
  const band = (range: string, value: string, argb: string, size: number, color = C.white) => {
    rs.mergeCells(range);
    const c = rs.getCell(range.split(":")[0]);
    c.value = value;
    c.style = { font: { bold: true, size, color: { argb: color } }, fill: fill(argb), alignment: { vertical: "middle", wrapText: true } };
  };
  band("A1:E1", "Resumen del mes", C.wine, 20);
  rs.getRow(1).height = 36;
  band("A2:E2", "Elige el mes que quieres ver (solo cambia los números amarillos):", C.pink, 13, C.wine);
  rs.getCell("A3").value = "Mes (número)";
  rs.getCell("A3").style = { font: { bold: true, size: 13, color: { argb: C.wine } }, fill: fill(C.pink) };
  rs.getCell("B3").value = local.getMonth() + 1;
  rs.getCell("B3").style = { font: { bold: true, size: 14 }, fill: fill(C.yellow), alignment: { horizontal: "center" }, border: thin };
  rs.mergeCells("C3:E3");
  rs.getCell("C3").value = "1 = enero, 12 = diciembre";
  rs.getCell("A4").value = "Año";
  rs.getCell("A4").style = { font: { bold: true, size: 13, color: { argb: C.wine } }, fill: fill(C.pink) };
  rs.getCell("B4").value = local.getFullYear();
  rs.getCell("B4").style = { font: { bold: true, size: 14 }, fill: fill(C.yellow), alignment: { horizontal: "center" }, border: thin };
  rs.getCell("B3").dataValidation = { type: "whole", operator: "between", formulae: [1, 12], allowBlank: false, showErrorMessage: true, error: "Escribe un número del 1 al 12" };
  band("A6:E6", "Totales de ese mes", C.wine, 14);
  const inMonth = (col: string) => `(${P("A")}>=DATE($B$4,$B$3,1))*(${P("A")}<DATE($B$4,$B$3+1,1))*${P(col)}`;
  const totals: [number, string, string, string][] = [
    [7, "Invertí", `SUMPRODUCT(${inMonth("D")}*${P("H")})`, MONEY],
    [8, "Vendí ($)", `SUMPRODUCT(${inMonth("E")}*${P("I")})`, MONEY],
    [9, "Ganancia del mes", `SUMIFS(${P("K")},${P("A")},">="&DATE($B$4,$B$3,1),${P("A")},"<"&DATE($B$4,$B$3+1,1))`, MONEY],
    [10, "Piezas vendidas", `SUMPRODUCT(${inMonth("I")})`, "0"],
  ];
  for (const [r, label, formula, numFmt] of totals) {
    rs.mergeCells(`A${r}:C${r}`);
    rs.mergeCells(`D${r}:E${r}`);
    rs.getCell(`A${r}`).value = label;
    rs.getCell(`A${r}`).style = { font: { size: 13 }, fill: fill(C.cream), border: thin };
    rs.getCell(`D${r}`).value = { formula };
    rs.getCell(`D${r}`).style = { font: { bold: true, size: 14, color: { argb: C.wine } }, fill: fill(C.green), numFmt, alignment: { horizontal: "center" }, border: thin };
  }
  band("A12:E12", "Los ganadores del mes", C.wine, 15);
  const winner = (labelRow: number, label: string, helper: string, valueFormula: string, numFmt: string) => {
    band(`A${labelRow}:E${labelRow}`, label, C.pink, 12, C.wine);
    const r = labelRow + 1;
    rs.mergeCells(`A${r}:C${r}`);
    rs.mergeCells(`D${r}:E${r}`);
    rs.getCell(`A${r}`).value = { formula: `IFERROR(IF(MAX(${P(helper)})="","Todavía no hay ventas",INDEX(${P("C")},MATCH(MAX(${P(helper)}),${P(helper)},0))),"Todavía no hay ventas")` };
    rs.getCell(`A${r}`).style = { font: { bold: true, size: 13 } };
    rs.getCell(`D${r}`).value = { formula: valueFormula };
    rs.getCell(`D${r}`).style = { font: { bold: true, size: 15, color: { argb: C.wine } }, fill: fill(C.green), numFmt, alignment: { horizontal: "center" } };
  };
  winner(13, "El que más ganancia dejó", "L", `MAX(${P("K")})`, MONEY);
  winner(15, "El que más se vendió (piezas)", "M", `MAX(${P("I")})`, "0");
  winner(17, "El de mejor margen (de lo vendido)", "N", `IFERROR(INDEX(${P("G")},MATCH(MAX(${P("N")}),${P("N")},0)),0)`, "0%");
  band("A20:E20", "Ranking del mes — ordenado por ganancia total", C.wine, 13);
  ["#", "Producto", "Vendí", "Ganancia total", "Margen"].forEach((h, i) => {
    const c = rs.getRow(21).getCell(i + 1);
    c.value = h;
    c.style = { font: { bold: true, size: 12, color: { argb: C.white } }, fill: fill(C.rank), alignment: { horizontal: "center" } };
  });
  for (let k = 1; k <= 10; k++) {
    const r = 21 + k;
    const pick = (col: string) => `IFERROR(INDEX(${P(col)},MATCH(LARGE(${P("L")},${k}),${P("L")},0)),"")`;
    rs.getCell(`A${r}`).value = k;
    rs.getCell(`B${r}`).value = { formula: pick("C") };
    rs.getCell(`C${r}`).value = { formula: pick("I") };
    rs.getCell(`D${r}`).value = { formula: pick("K") };
    rs.getCell(`D${r}`).numFmt = MONEY;
    rs.getCell(`D${r}`).font = { bold: true };
    rs.getCell(`E${r}`).value = { formula: pick("G") };
    rs.getCell(`E${r}`).numFmt = "0%";
  }
  rs.mergeCells("A33:E35");
  rs.getCell("A33").value = "Cómo leerlo: «Ganancia total» es lo que realmente te quedó de ese producto. «Margen» es qué parte del precio de venta es ganancia: entre más alto el %, mejor negocio por pieza. Un producto puede tener margen altísimo pero vender poco; por eso mira las dos cosas.";
  rs.getCell("A33").style = { alignment: { wrapText: true, vertical: "top" }, font: { size: 11, color: { argb: C.grey } } };

  // ───────── Cómo usarlo ─────────
  const hs = wb.addWorksheet("Cómo usarlo");
  hs.getColumn("A").width = 88;
  hs.getCell("A1").value = "Cómo usarlo";
  hs.getCell("A1").style = { font: { bold: true, size: 20, color: { argb: C.white } }, fill: fill(C.wine) };
  const tips: [string, string][] = [
    ["1. Este archivo sale de Reymen", "Cada producto que agregaste en Reymen Reventa es una fila, con lo que te costó, en cuánto se vendió (o su precio publicado), cuántas compraste y cuántas vendiste."],
    ["2. No hagas cuentas", "La ganancia por pieza, el margen, cuántas te quedan y la ganancia total salen solas en las celdas verdes."],
    ["3. Para vender, usa Reymen", "Registra cada venta en Reymen («Ya se vendió») y vuelve a descargar el Excel. Lo que cambies aquí no se sube a Reymen."],
    ["4. Resumen del mes", "En la pestaña «Resumen» pon el número del mes y el año: ahí ves cuánto ganaste, qué producto dejó más ganancia, cuál se vendió más y cuál tiene mejor margen."],
    ["5. La fecha", "La «Fecha de compra» es el día en que diste de alta el producto en Reymen."],
  ];
  let r = 3;
  for (const [title, text] of tips) {
    hs.getCell(`A${r}`).value = title;
    hs.getCell(`A${r}`).style = { font: { bold: true, size: 14, color: { argb: C.wine } }, fill: fill(C.pink) };
    hs.getCell(`A${r + 1}`).value = text;
    hs.getCell(`A${r + 1}`).style = { font: { size: 12 }, alignment: { wrapText: true } };
    r += 3;
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
