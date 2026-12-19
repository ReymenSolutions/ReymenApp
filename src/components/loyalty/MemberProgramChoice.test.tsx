import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ select: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }) }));
vi.mock("@/actions/loyalty-public", () => ({ selectMyLoyaltyProgram: mocks.select }));
import { MemberProgramChoice } from "./MemberProgramChoice";
const props = { slug: "taller-wolf", token: "personal-token", current: "oil", selected: true, programs: [{ id: "oil", name: "Cambio de aceite gratis" }, { id: "pads", name: "Cambio de balatas al 50%" }], lang: "es", theme: { cardTemplate: "premium" } };
afterEach(() => { cleanup(); vi.resetAllMocks(); });
describe("Premium program selector", () => {
  it("opens choices without saving, then confirms exactly the chosen program through the existing action", async () => {
    mocks.select.mockResolvedValue({ token: "returned-personal-token" });
    render(<MemberProgramChoice {...props} />);
    expect(screen.getByRole("button", { name: "Elegir programa" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
    expect(mocks.select).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Cambio de balatas al 50%" }));
    expect(mocks.select).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Elegir programa" }));
    await waitFor(() => expect(mocks.select).toHaveBeenCalledWith({ slug: "taller-wolf", token: "personal-token", programId: "pads" }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(expect.stringContaining("returned-personal-token")));
  });
  it("keeps the card and shows an error if the server rejects the switch", async () => {
    mocks.select.mockRejectedValue(new Error("No se pudo cambiar el programa"));
    render(<MemberProgramChoice {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
    fireEvent.click(screen.getByRole("radio", { name: "Cambio de balatas al 50%" }));
    fireEvent.click(screen.getByRole("button", { name: "Elegir programa" }));
    await screen.findByRole("alert");
    expect(mocks.replace).not.toHaveBeenCalled();
  });
  it("classic exposes the same existing confirmation action through the new pill design", async () => {
    mocks.select.mockResolvedValue({ token: "new-token" });
    render(<MemberProgramChoice {...props} theme={{ cardTemplate: "classic", cardAccent: "#0055AA" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
    expect(mocks.select).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Cambio de balatas al 50%" }));
    fireEvent.click(screen.getByRole("button", { name: "Elegir programa" }));
    await waitFor(() => expect(mocks.select).toHaveBeenCalledWith({ slug: props.slug, token: props.token, programId: "pads" }));
  });
});
