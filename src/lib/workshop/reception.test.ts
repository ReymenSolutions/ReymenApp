import { expect, it } from "vitest";
import { mergeReception } from "./reception";
it("combina daños guardados por otra persona con combustible local sin perder la captura", () => {
  expect(mergeReception({damage:"",fuel:""}, {damage:"",fuel:"1/2"}, {damage:"puerta",fuel:"1/4"}))
    .toEqual({damage:"puerta",fuel:"1/2"});
});
