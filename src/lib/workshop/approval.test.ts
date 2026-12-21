import { expect,it } from "vitest";
import { approval } from "./approval";
it("exige medio y evidencia para WhatsApp, llamada y autorización presencial",()=>{
  for (const via of ["","WhatsApp","Llamada","En persona"]) expect(approval.safeParse({via}).success).toBe(false);
  expect(approval.safeParse({via:"WhatsApp",reference:"Mensaje 10:15"}).success).toBe(true);
  for(const via of ["Llamada","En persona"]) {
    const data = {via,name:"Cliente",when:"2026-12-19T10:15",note:"Acepta el presupuesto"};
    expect(approval.safeParse(data).success).toBe(true);
    expect(approval.safeParse({...data,when:"2026-02-30T10:15"}).success).toBe(false);
  }
});
