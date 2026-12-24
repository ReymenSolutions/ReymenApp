import { defineConfig } from "@playwright/test";
import fiscal from "./playwright.fiscal.config";

const server = fiscal.webServer!;
if (Array.isArray(server)) throw Error("Se requiere un solo servidor local.");
// El servidor de desarrollo compila cada pantalla la primera vez: cinco segundos no siempre alcanzan en CI.
export default defineConfig({ ...fiscal, expect: { timeout: 15_000 }, testMatch: ["workshop-ux-p0.spec.ts", "workshop-cierre.spec.ts"],
  webServer: { ...server, env: { ...server.env, WORKSHOP_FISCAL_SANDBOX_ENABLED: "false" } },
});
