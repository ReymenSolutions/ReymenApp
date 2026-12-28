import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const setMode = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@/actions/agent", () => ({ setAgentChannelMode: setMode }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/context/preferences", () => ({ usePreferences: () => ({ lang: "es" }) }));
import { AgentModesPanel } from "./AgentModesPanel";

const show = (props: Partial<Parameters<typeof AgentModesPanel>[0]> = {}) => {
  render(<AgentModesPanel initial={{ whatsapp: "SUGGEST" }} cap={{ cap: null, overBy: 0 }} canEdit aiConfigured plainLanguage {...props} />);
  const group = screen.getByRole("radiogroup", { name: "WhatsApp" });
  return (name: string) => within(group).getByRole("radio", { name });
};

describe("modos del Agente IA", () => {
  beforeEach(() => setMode.mockClear());

  it("con todo conectado, Autónomo pide confirmación y cancelar no cambia nada", async () => {
    const radio = show();
    radio("Con aprobación").focus();
    fireEvent.keyDown(radio("Con aprobación"), { key: "ArrowRight" });
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(radio("Autónomo")).toHaveFocus());
    expect(setMode).not.toHaveBeenCalled();
    expect(radio("Con aprobación")).toBeChecked();
  });

  it.each([["sin IA", { aiConfigured: false }], ["sin WhatsApp", { disconnected: ["whatsapp"] }]])("%s no deja elegir Autónomo", (_name, props) => {
    const radio = show(props);
    expect(radio("Autónomo")).toBeDisabled();
    fireEvent.click(radio("Autónomo"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("si Autónomo estaba guardado y se desconectó, se puede apagar con el teclado", () => {
    const radio = show({ initial: { whatsapp: "AUTO" }, disconnected: ["whatsapp"] });
    expect(radio("Autónomo")).not.toBeChecked();
    expect(radio("Desactivado")).toHaveAttribute("tabindex", "0");
  });
});
