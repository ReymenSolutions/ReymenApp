import React from "react";
import { expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EnrollmentProgramChoice } from "./EnrollmentProgramChoice";
it("changes the preview via GET, retaining branch without enrolling a member", () => {
  const { container } = render(<EnrollmentProgramChoice slug="taller-wolf" branch="centro" current="a" lang="es" theme={{ cardTemplate: "premium" }} programs={[{ id: "a", name: "Actual" }, { id: "b", name: "Otro" }]} />);
  expect(screen.getByRole("button", { name: "Elegir programa" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
  fireEvent.click(screen.getByRole("radio", { name: "Otro" }));
  expect(screen.getByRole("button", { name: "Elegir programa" })).toBeEnabled();
  expect(container.querySelector('input[name="program"]')).toHaveValue("b");
  expect(container.querySelector('input[name="suc"]')).toHaveValue("centro");
  expect(container.querySelector("form")).toHaveAttribute("method", "get");
  expect(container.querySelector("form")).toHaveAttribute("action", "/lealtad/taller-wolf");
});
