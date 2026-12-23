import { defineConfig } from "@playwright/test";
import fiscal from "./playwright.fiscal.config";

const server = fiscal.webServer!;
if (Array.isArray(server)) throw Error("Se requiere un solo servidor local.");
export default defineConfig({ ...fiscal, testMatch: ["workshop-ux-p0.spec.ts", "workshop-cierre.spec.ts"],
  webServer: { ...server, env: { ...server.env, WORKSHOP_FISCAL_SANDBOX_ENABLED: "false" } },
});
