import React from "react";
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ProgramForm, type ProgramFormValues } from "./ProgramForm";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/actions/loyalty", () => ({ saveLoyaltyProgram: vi.fn() }));
vi.mock("@/context/preferences", () => ({ usePreferences: () => ({ lang: "es" }) }));
const initial: ProgramFormValues = { name:"Nueva promo",description:"",status:"ACTIVE",visitGoal:11,rewardType:"FREE_ITEM",rewardName:"Bebida gratis",rewardDescription:"",rewardHeadline:"Texto del programa",scope:"ORGANIZATION",branchId:"",cardTemplate:"",cardColor:"#FFFFFF",cardAccent:"#C2410C",cardIcon:"car" };
it("shows the same Wolf Black preview for a saved light palette without changing the program rule",()=>{
  const {container}=render(<ProgramForm initial={initial} wolf logoUrl="/taller-wolf-logo-limpio.png" branches={[]} businessName="Taller Automotriz Wolf" isNew={false} readOnly={false}/>);
  expect(screen.getByText("WOLF CLUB")).toBeVisible();
  expect(screen.getByText("BLACK MEMBER")).toBeVisible();
  expect(screen.getByRole("region",{name:"Taller Automotriz Wolf"})).toHaveTextContent("7 / 11 visitas");
  expect(screen.getByRole("region",{name:"Taller Automotriz Wolf"})).toHaveTextContent("Bebida gratis");
  expect(screen.getByRole("region",{name:"Taller Automotriz Wolf"}).style.getPropertyValue("--card-base")).toBe("#111214");
  expect(container.querySelector('[class*="wolfBlack"]')).toBeTruthy();
  expect(container.querySelector('[src="/taller-wolf-logo-transparente.webp"]')).toBeTruthy();
  fireEvent.change(container.querySelector("#p-template")!,{target:{value:"classic"}});
  expect(screen.queryByText("WOLF CLUB")).toBeNull();
  expect(screen.getByRole("region",{name:"Taller Automotriz Wolf"})).toHaveTextContent("7 / 11 visitas");
  expect(initial.cardColor).toBe("#FFFFFF");expect(initial.visitGoal).toBe(11);
});
it("does not brand another business as Wolf",()=>{
  render(<ProgramForm initial={{...initial,cardTemplate:"premium"}} branches={[]} businessName="Otro negocio" isNew={false} readOnly/>);
  expect(screen.queryByText("WOLF CLUB")).toBeNull();
});
