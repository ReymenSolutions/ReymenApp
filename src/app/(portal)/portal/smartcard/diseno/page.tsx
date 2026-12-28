import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isTestEnv } from "@/lib/app-env";
import { getServerLang } from "@/lib/i18n-server";
import { isWorkshopOrg } from "@/lib/modules";
import { normalizeWhatsapp, wolfSiteOrigin } from "@/lib/public-api";
import { prisma } from "@/lib/prisma";
import { spacedPhone } from "@/lib/phone";
import { workshopBusiness } from "@/lib/workshop/business";
import { SmartcardCardPreview } from "@/components/portal/SmartcardCardPreview";
import type { CardTokens } from "@/lib/smartcard-theme";

/**
 * Galería del diseño de la tarjeta pública, SOLO en el ambiente de prueba (apptest): ahí SmartCard
 * no tiene llaves, así que no hay perfiles reales que editar. Perfil ficticio, nada se guarda ni se
 * consulta fuera. En producción esta ruta no existe (404).
 */
const VARIANTS: { name: string; tokens: CardTokens }[] = [
  { name: "Minimal · claro morado", tokens: { primary: "#111111", accent: "#6C5CE7", dark: false, background: null, layout: "minimal" } },
  { name: "Dark · oscuro cyan", tokens: { primary: "#FFFFFF", accent: "#22D3EE", dark: true, background: null, layout: "minimal" } },
  { name: "Corporate · claro azul", tokens: { primary: "#0F172A", accent: "#2563EB", dark: false, background: null, layout: "corporate" } },
  { name: "Real Estate · claro beige", tokens: { primary: "#1B4332", accent: "#B45309", dark: false, background: null, layout: "real_estate" } },
];

// Lo que no vive en la configuración del taller. Teléfono, dirección, horario y garantía se leen de ahí.
const WOLF_TOKENS: CardTokens = { primary: "#FFFFFF", accent: "#E11D2E", dark: true, background: null, layout: "wolf" };
const WOLF_DATA = {
  displayName: "Taller Wolf",
  jobTitle: "Afinación, frenos, suspensión y diagnóstico",
  email: "ricardo@tallerwolf.com",
  website: "https://tallerwolf.com",
};
const WOLF_LINKS = [
  { id: "w1", title: "Cotizar servicio", icon: "document", subtitle: "Obtén una cotización rápida y sin compromiso." },
  { id: "w2", title: "Agenda tu cita", icon: "calendar", subtitle: "Programa fecha y hora con el taller" },
  { id: "w3", title: "Cotización por escrito", icon: "reviews", subtitle: "Conoce el precio antes de autorizar" },
];

export default async function SmartcardDesignPreview() {
  if (!isTestEnv()) notFound();
  const session = await auth();
  if (!session?.user.organizationId) redirect("/login");
  const orgId = session.user.organizationId;
  const lang = await getServerLang();
  // Un taller ve su tarjeta con sus datos; las variantes de otros giros no le sirven.
  if (await isWorkshopOrg(orgId)) return WorkshopCard({ organizationId: orgId, es: lang === "es" });
  const es = lang === "es";
  const data = {
    displayName: "Nombre de Ejemplo",
    jobTitle: es ? "Asesor comercial" : "Sales advisor",
    company: "Empresa Demo",
    bio: es ? "Texto de ejemplo para mostrar cómo se ve la biografía en la tarjeta digital." : "Sample text showing how the bio looks on the digital card.",
    phone: "+528100000000",
    whatsapp: "+528100000000",
    email: "contacto@ejemplo.com",
    address: "Monterrey, N.L.",
    instagram: "x",
    facebook: "x",
    linkedin: "x",
  };
  const links = [
    { id: "l1", title: es ? "Catálogo de productos" : "Product catalog", icon: "shopping", subtitle: es ? "Ver lista y precios" : "See list and prices" },
    { id: "l2", title: es ? "Déjanos una reseña" : "Leave us a review", icon: "reviews" },
    { id: "l3", title: es ? "Agenda una cita" : "Book an appointment", icon: null, subtitle: es ? "Próxima disponibilidad: Mañana 10:30" : "Next availability: Tomorrow 10:30" },
  ];
  return (
    <section className="mx-auto w-full max-w-6xl">
      <h1 className="text-2xl font-semibold">{es ? "SmartCard · diseño de la tarjeta" : "SmartCard · card design"}</h1>
      <p className="mt-2 text-sm text-slate-600">
        {es
          ? "Solo en el ambiente de prueba. Perfil ficticio con las 4 variantes base; así se verá la tarjeta pública al publicarse."
          : "Test environment only. Fictitious profile in the 4 base variants; this is how the public card will look once published."}
      </p>
      <div className="mt-6 grid gap-8 sm:grid-cols-2 xl:grid-cols-4">
        {VARIANTS.map((v) => (
          <div key={v.name}>
            <p className="mb-2 text-center text-sm font-semibold text-slate-700">{v.name}</p>
            <SmartcardCardPreview data={data} links={links} products={[]} tokens={v.tokens} lang={lang === "en" ? "en" : "es"} caption={false} />
          </div>
        ))}
      </div>
      <h2 className="mt-10 text-lg font-semibold">{es ? "Plantilla personalizada · Taller Wolf" : "Custom template · Taller Wolf"}</h2>
      <p className="mt-1 text-sm text-slate-600">{es ? "Solo para los perfiles con el tema «Taller Wolf». Las demás tarjetas usan las variantes de arriba." : "Only for profiles using the “Taller Wolf” theme. Other cards use the variants above."}</p>
      <div className="mt-4 max-w-[320px]">
        <SmartcardCardPreview data={WOLF_DATA} links={WOLF_LINKS} products={[]} tokens={WOLF_TOKENS} lang={lang === "en" ? "en" : "es"} caption={false} />
      </div>
      <p className="mt-6 text-sm"><Link href="/portal/smartcard" className="text-blue-800 underline">{es ? "Volver a SmartCard" : "Back to SmartCard"}</Link></p>
    </section>
  );
}

async function WorkshopCard({ organizationId, es }: { organizationId: string; es: boolean }) {
  const [business, settings] = await Promise.all([workshopBusiness(organizationId), prisma.workshopSettings.findUnique({ where: { organizationId }, select: { garantiaDias: true, garantiaKm: true } })]);
  const phone = business.phone ? normalizeWhatsapp(business.phone) ?? business.phone : undefined;
  const missing = [!business.phone && (es ? "teléfono" : "phone"), !business.address && (es ? "dirección" : "address"), !business.hours && (es ? "horario" : "hours")].filter(Boolean);
  // Cotizar y agendar abren los formularios del sitio: llegan a Contactos y a «Por atender» marcados como SmartCard.
  const site = wolfSiteOrigin();
  const pages: Record<string, string> = { w1: "cotizar.html", w2: "agendar.html", w3: "cotizar.html" };
  const links = WOLF_LINKS.map((link) => ({ ...link, href: site ? `${site}/${pages[link.id]}?source=smartcard` : undefined }));
  const vcard = ["BEGIN:VCARD", "VERSION:3.0", `FN:${WOLF_DATA.displayName}`, `ORG:${WOLF_DATA.displayName}`, phone && `TEL;TYPE=WORK,VOICE:${phone}`, `EMAIL:${WOLF_DATA.email}`, `URL:${WOLF_DATA.website}`, business.address && `ADR;TYPE=WORK:;;${business.address.replace(/([,;\\])/g, "\\$1")};;;;`, "END:VCARD"].filter(Boolean).join("\r\n");
  const actions = { call: phone && `tel:${phone}`, whatsapp: phone && `https://wa.me/${phone.replace(/\D/g, "")}`, email: `mailto:${WOLF_DATA.email}`, save: `data:text/vcard;charset=utf-8,${encodeURIComponent(vcard)}`, maps: business.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.address)}` : undefined };
  const data = { ...WOLF_DATA, actions, phoneLabel: business.phone ? spacedPhone(business.phone) : undefined, phone, whatsapp: phone, address: business.address ?? undefined, bio: business.hours ?? undefined,
    warranty: settings && settings.garantiaDias > 0 ? (es ? `Garantía ${settings.garantiaDias} días / ${settings.garantiaKm.toLocaleString("en-US")} km` : `${settings.garantiaDias}-day / ${settings.garantiaKm.toLocaleString("en-US")} km warranty`) : undefined };
  return <section className="mx-auto w-full max-w-6xl">
    <h1 className="text-2xl font-semibold">{es ? "Diseño de tu tarjeta digital" : "Your digital card design"}</h1>
    <p className="mt-2 max-w-xl text-sm text-slate-700">{es ? "Vista previa del ambiente de prueba, con los datos de Talleres → Configuración. La tarjeta publicada se actualiza aparte." : "Test environment preview using Workshop → Settings. The published card is updated separately."}</p>
    {missing.length > 0 && <p role="status" className="mt-3 max-w-xl rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{es ? `Falta guardar: ${missing.join(", ")}.` : `Missing: ${missing.join(", ")}.`}</p>}
    <div className="mt-6 max-w-[320px]"><SmartcardCardPreview data={data} links={links} products={[]} tokens={WOLF_TOKENS} lang={es ? "es" : "en"} caption={false} /></div>
    {site && <p className="mt-4 max-w-xl text-sm text-slate-700">{es ? "«Cotizar» y «Agenda tu cita» abren los formularios del sitio. Lo que envíe el cliente llega a Contactos y a Talleres → Por atender." : "“Quote” and “Book” open the website forms. What the customer sends reaches Contacts and Workshop → To review."}</p>}
    <p className="mt-6 text-sm"><Link href="/portal/workshop?tab=settings" className="mr-4 text-blue-800 underline">{es ? "Cambiar estos datos" : "Change these details"}</Link><Link href="/portal/smartcard" className="text-blue-800 underline">{es ? "Volver a SmartCard" : "Back to SmartCard"}</Link></p>
  </section>;
}
