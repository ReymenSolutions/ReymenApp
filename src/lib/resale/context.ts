import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getServerLang } from "@/lib/i18n-server";
import { requireModule } from "@/lib/modules";

export function canManageResale(role: string) {
  return ["OWNER", "ADMIN", "SUPER_ADMIN", "MANAGER"].includes(role);
}

/** Contexto protegido de Reventa: sesión, rol con acceso a costos y módulo RESALE. */
export const getResaleContext = cache(async () => {
  const session = await auth();
  if (!session?.user.organizationId) redirect("/login");
  if (!canManageResale(session.user.role)) redirect("/portal/dashboard");
  const organizationId = session.user.organizationId;
  await requireModule(organizationId, "RESALE");
  return { organizationId, userId: session.user.id, lang: await getServerLang() };
});
