import { expect, it } from "vitest";
import { mergeReception, completeChecklist } from "./reception";
it("combina daños guardados por otra persona con combustible local sin perder la captura", () => {
  expect(mergeReception({damage:"",fuel:""}, {damage:"",fuel:"1/2"}, {damage:"puerta",fuel:""}))
    .toEqual({damage:"puerta",fuel:"1/2"});
});

it("distingue daños pendientes de revisión negativa y exige pertenencias",()=>{
  expect(completeChecklist({})).toBe(false);
  expect(completeChecklist({sinDanos:"yes",pertenencias:" "})).toBe(false);
  expect(completeChecklist({danosPrevios:"",pertenencias:"Ninguna"})).toBe(false);
  expect(completeChecklist({sinDanos:"yes",pertenencias:"Ninguna"})).toBe(true);
  expect(completeChecklist({danosPrevios:"Puerta",pertenencias:"Bolso"})).toBe(true);
});

it("exige elegir entre lecturas en conflicto y conserva el motivo con la lectura",()=>{
  const base={kilometrajeIngreso:"100",unreadable:"",reason:""};
  const mine={...base,kilometrajeIngreso:"120"};
  const saved={...base,kilometrajeIngreso:"150"};
  expect(()=>mergeReception(base,mine,saved)).toThrow(/elegir/);
  expect(mergeReception(base,mine,saved,{kilometrajeIngreso:"saved"})).toEqual(saved);
  const broken={kilometrajeIngreso:"",unreadable:"yes",reason:"Avería"};
  expect(mergeReception(base,broken,saved,{kilometrajeIngreso:"mine"})).toEqual(broken);
});
