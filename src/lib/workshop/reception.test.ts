import { expect, it } from "vitest";
import { mergeReception, completeChecklist } from "./reception";
it("combina daños guardados por otra persona con combustible local sin perder la captura", () => {
  expect(mergeReception({damage:"",fuel:""}, {damage:"",fuel:"1/2"}, {damage:"puerta",fuel:"1/4"}))
    .toEqual({damage:"puerta",fuel:"1/2"});
});

it("distingue daños pendientes de revisión negativa y exige pertenencias",()=>{
  expect(completeChecklist({})).toBe(false);
  expect(completeChecklist({sinDanos:"yes",pertenencias:" "})).toBe(false);
  expect(completeChecklist({danosPrevios:"",pertenencias:"Ninguna"})).toBe(false);
  expect(completeChecklist({sinDanos:"yes",pertenencias:"Ninguna"})).toBe(true);
  expect(completeChecklist({danosPrevios:"Puerta",pertenencias:"Bolso"})).toBe(true);
});
