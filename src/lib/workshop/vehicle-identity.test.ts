import { expect, it } from "vitest";
import { vehicleLabel, placeholderIdentifier } from "./vehicle-identity";
it.each(["AUTO","XXX","Ninguna","no tiene","sin-placa","PENDIENTE","123","PERMISO","000","—","N/A","sin VIN"])("rechaza el relleno %s",value=>{
  expect(placeholderIdentifier(value)).toBe(true);
});
it("distingue dos autos sin placas y da prioridad al dato real",()=>{
  const a={id:"a",placas:null,identificacionAlterna:"UX-01-A"};
  expect(vehicleLabel(a,true)).toBe("Sin placas · ID UX-01-A");
  expect(vehicleLabel({...a,identificacionAlterna:"UX-01-B"},false)).toBe("No plates · ID UX-01-B");
  expect(vehicleLabel({...a,placas:"ABC-234"},true)).toBe("ABC-234");
  expect(placeholderIdentifier("UX-01-A")).toBe(false);
});
