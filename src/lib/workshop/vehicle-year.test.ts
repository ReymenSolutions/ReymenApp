import { describe, expect, it } from "vitest";
import { maxVehicleYear, vehicleYear } from "./vehicle-year";

describe("año del vehículo", () => {
  it("acepta hasta el modelo del año siguiente", () => {
    expect(maxVehicleYear(new Date("2026-12-23T18:00:00Z"))).toBe(2027);
    expect(vehicleYear.parse(String(maxVehicleYear()))).toBe(maxVehicleYear());
  });
  it("rechaza años imposibles", () => {
    for (const year of [2100, maxVehicleYear() + 1, 1899, "abc"]) expect(vehicleYear.safeParse(year).success).toBe(false);
  });
});
