import { it, expect } from "vitest";
import { parseWorkshopMileage as parse } from "./mileage";
it.each(["12000","12,000","12.000","12 000"])("interpreta %s", s=>expect(parse(s)).toBe(12000));
it.each(["12.5","1,,2","1 000,000","1.2.3","10000001","-1"])("rechaza %s",s=>expect(parse(s)).toBeUndefined());
it("distingue ausencia de cero",()=>{expect(parse("")).toBeNull();expect(parse("0")).toBe(0);});
