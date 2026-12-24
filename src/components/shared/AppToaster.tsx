"use client";

import { usePathname } from "next/navigation";
import { Toaster } from "sonner";

export function AppToaster() {
  const resale = Boolean(usePathname()?.startsWith("/portal/reventa"));
  return resale
    ? <Toaster richColors visibleToasts={1} position="bottom-right" offset={{ bottom: "calc(24px + var(--test-banner-height, 0px))" }} mobileOffset={{ bottom: "calc(5.5rem + env(safe-area-inset-bottom) + var(--test-banner-height, 0px))" }} />
    : <Toaster richColors position="top-right" mobileOffset={{ top: 72 }} />;
}
