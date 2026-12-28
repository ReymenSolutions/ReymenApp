import { redirect } from "next/navigation";
import { Zap } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isWorkshopOrg, requireModule } from "@/lib/modules";
import { templateFitsWorkshop } from "@/lib/vertical";
import { plural } from "@/lib/workshop/format";
import { WorkshopAutomations } from "@/components/workshop/WorkshopAutomations";
import { PageHeader } from "@/components/shared/PageHeader";
import { TemplateFilters } from "@/components/portal/TemplateFilters";
import { TemplatePackages } from "@/components/portal/TemplatePackages";
import { PortalSectionTabs } from "@/components/portal/PortalSectionTabs";
import { getAutomationsTabs } from "@/lib/portal-nav-tabs";
import { getServerT, getServerLang } from "@/lib/i18n-server";
import { INDUSTRY_LABELS as INDUSTRY_LABELS_BY_LANG } from "@/lib/industries";


const CATEGORY_LABELS_ES: Record<string, string> = {
  lead_capture:  "Captura de leads",
  appointments:  "Agendamiento",
  follow_up:     "Seguimiento",
  crm:           "CRM",
  retention:     "Retención",
  notifications: "Notificaciones",
  onboarding:    "Onboarding",
};

const CATEGORY_LABELS_EN: Record<string, string> = {
  lead_capture:  "Lead capture",
  appointments:  "Appointments",
  follow_up:     "Follow-up",
  crm:           "CRM",
  retention:     "Retention",
  notifications: "Notifications",
  onboarding:    "Onboarding",
};

async function getTemplateMarketplace(orgId: string) {
  const [templates, installations, packages, org] = await Promise.all([
    prisma.automationTemplate.findMany({
      where: { isPublished: true },
      orderBy: [{ industry: "asc" }, { name: "asc" }],
      // Explicit select — the marketplace grid never shows longDescription
      // (a Text column, only used on the template detail page), no reason
      // to pull it for every published template on every org's page load.
      select: {
        id: true,
        name: true,
        description: true,
        industry: true,
        category: true,
        iconEmoji: true,
        versions: { where: { isLatest: true }, take: 1, select: { version: true } },
        _count: { select: { installations: { where: { status: "ACTIVE" } } } },
      },
    }),
    prisma.templateInstallation.findMany({
      where: { organizationId: orgId, status: "ACTIVE" },
      select: { templateId: true },
    }),
    prisma.templatePackage.findMany({
      where: { isPublished: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        industry: true,
        iconEmoji: true,
        items: {
          orderBy: { order: "asc" },
          where: { template: { isPublished: true } },
          select: { template: { select: { id: true, name: true, iconEmoji: true } } },
        },
      },
    }),
    prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { industry: true } }),
  ]);

  const installedIds = installations.map((i) => i.templateId);
  return { templates, installedIds, packages, orgIndustry: org.industry };
}

export default async function PortalTemplatesPage() {
  const session = await auth();
  if (!session?.user.organizationId) return redirect("/login");
  const orgId = session.user.organizationId;

  // Installing a template (individually or via a package) always creates an
  // Automation — the whole marketplace is a AUTOMATIONS-module experience,
  // same gate the install action itself already enforces server-side.
  await requireModule(orgId, "AUTOMATIONS");

  const [market, workshop, lang, t] = await Promise.all([
    getTemplateMarketplace(orgId),
    isWorkshopOrg(orgId),
    getServerLang(),
    getServerT(),
  ]);
  const { installedIds, orgIndustry } = market;
  const fits = (row: { industry: string }) => !workshop || templateFitsWorkshop(row.industry);
  const templates = market.templates.filter((row) => fits(row) || installedIds.includes(row.id)), packages = market.packages.filter(fits);
  const INDUSTRY_LABELS = INDUSTRY_LABELS_BY_LANG[lang];
  const CATEGORY_LABELS = lang === "es" ? CATEGORY_LABELS_ES : CATEGORY_LABELS_EN;

  return (
    <div>
      <PageHeader
        title={lang === "es" ? "Plantillas de automatización" : "Automation Templates"}
        description={lang === "es" ? `${plural(templates.length, "plantilla disponible", "plantillas disponibles")} · ${plural(installedIds.length, "instalada", "instaladas")}` : `${templates.length} templates available · ${installedIds.length} installed`}
      />

      <PortalSectionTabs tabs={getAutomationsTabs(t)} />
      {workshop && <WorkshopAutomations organizationId={orgId} es={lang === "es"} />}

      <div className="info-box mb-5 rounded-lg border border-brand-100 bg-brand-50 p-4">
        <div className="flex items-start gap-3">
          <Zap className="info-box-icon h-5 w-5 text-brand-600 mt-0.5 flex-shrink-0" />
          <div>
            <p className="info-box-title text-sm font-medium text-brand-900">{lang === "es" ? "Plantillas listas de Reymen" : "Pre-built templates by Reymen"}</p>
            <p className="info-box-text text-sm text-brand-700 mt-0.5">
              {lang === "es"
                ? "Instala una plantilla con un clic. Usa el buscador o las categorías para encontrar la que necesitas."
                : "Install a template in one click and activate proven automations for your industry. Use the search or category filters to find the right template."}
            </p>
          </div>
        </div>
      </div>

      {packages.length > 0 && (
        <TemplatePackages
          packages={packages}
          installedTemplateIds={installedIds}
          orgIndustry={orgIndustry}
          industryLabels={INDUSTRY_LABELS}
          lang={lang}
        />
      )}

      <TemplateFilters
        templates={templates}
        installedIds={installedIds}
        industryLabels={INDUSTRY_LABELS}
        categoryLabels={CATEGORY_LABELS}
      />
    </div>
  );
}

