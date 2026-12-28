import { describe, expect, it } from "vitest";
import { closedDaysFor, officialHolidays } from "./holidays";

describe("festivos oficiales", () => {
  it("calcula las fechas fijas y los lunes recorridos", () => {
    expect(officialHolidays(2026)).toEqual(["2026-01-01", "2026-02-02", "2026-03-16", "2026-05-01", "2026-09-16", "2026-11-16", "2026-12-25"]);
    expect(officialHolidays(2027)).toEqual(["2027-01-01", "2027-02-01", "2027-03-15", "2027-05-01", "2027-09-16", "2027-11-15", "2027-12-25"]);
    expect(officialHolidays(2030)).toContain("2030-10-01");
  });
  it("cierra de fábrica, respeta el que se abre y conserva los días propios", () => {
    expect(closedDaysFor(2026, [], [])).toEqual(expect.arrayContaining(["2026-12-25", "2027-01-01"]));
    const days = closedDaysFor(2026, ["2026-12-31"], ["2027-01-01"]);
    expect(days).toContain("2026-12-31");
    expect(days).not.toContain("2027-01-01");
  });
});
