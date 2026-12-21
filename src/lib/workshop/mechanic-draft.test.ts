import { expect, it } from "vitest";
import { mechanicContent } from "./mechanic-draft";

const line={tipo:"REFACCION",concepto:"Filtro",cantidad:"2.5",unidad:"pza"};
const draft={vehicle:"UX-230",title:"Revisión de aceite",lines:[line]};
it("admite trabajo y piezas sin datos monetarios",()=>{
  expect(mechanicContent.parse({...draft,lines:[line,{...line,tipo:"MANO_DE_OBRA"}]}).lines).toHaveLength(2);
});
it.each(["precioUnitarioNeto","costoUnitarioNeto","margen","total","organizationId","quoteId"])("rechaza %s en cabecera y línea",key=>{
  expect(mechanicContent.safeParse({...draft,[key]:1}).success).toBe(false);
  expect(mechanicContent.safeParse({...draft,lines:[{...line,[key]:1}]}).success).toBe(false);
});
it.each(["0","-1","0.0001","NaN"])("rechaza cantidad %s",cantidad=>{
  expect(mechanicContent.safeParse({...draft,lines:[{...line,cantidad}]}).success).toBe(false);
});
