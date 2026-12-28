import { createLucideIcon } from "lucide-react";

/** Auto de frente con parabrisas y faros, el mismo en todo el módulo de Talleres. */
export const CarIcon = createLucideIcon("CarIcon", [
  ["path", { key: "body", fill: "currentColor", fillOpacity: "0.22", d: "M7.4 4h9.2c.4 0 .75.18.97.5L20 8.1h1.7a.75.75 0 0 1 .72.95l-.1.35a.75.75 0 0 1-.4.47l-.9.42 1 1.6c.08.13.13.3.13.46v7a.75.75 0 0 1-.75.75h-2.9a.75.75 0 0 1-.75-.75V18H6.25v1.35a.75.75 0 0 1-.75.75H2.6a.75.75 0 0 1-.75-.75v-7c0-.16.05-.33.13-.46l1-1.6-.9-.42a.75.75 0 0 1-.4-.47l-.1-.35A.75.75 0 0 1 2.3 8.1H4l2.43-3.6c.22-.32.57-.5.97-.5Z" }],
  ["path", { key: "glass", fill: "currentColor", stroke: "none", d: "M7.35 6.4h9.3c.26 0 .49.17.57.42l1.03 3.35a.6.6 0 0 1-.57.78H6.32a.6.6 0 0 1-.57-.78l1.03-3.35a.6.6 0 0 1 .57-.42Z" }],
  ["path", { key: "lights", d: "m5 13.8 2.3.55M19 13.8l-2.3.55" }],
]);
