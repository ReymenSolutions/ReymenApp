import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isTestEnv } from "@/lib/app-env";
import { getServerLang } from "@/lib/i18n-server";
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

// Datos públicos de Taller Wolf (mismos de su web: dirección, horario y WhatsApp).
const WOLF_TOKENS: CardTokens = { primary: "#FFFFFF", accent: "#E11D2E", dark: true, background: null, layout: "wolf" };
const WOLF_DATA = {
  displayName: "Taller Wolf",
  jobTitle: "Afinación, frenos, suspensión y diagnóstico",
  address: "Burocratas 515, Col. Burócratas del Estado, Monterrey, N.L.",
  bio: "Lun–Vie 9:00–19:00 · Sáb 9:00–15:00",
  photoUrl: "/taller-wolf-cabeza.webp",
  phone: "+528711079931",
  whatsapp: "+528711079931",
  email: "ricardo@tallerwolf.com",
  website: "https://tallerwolf.com",
};
const WOLF_LINKS = [
  { id: "w1", title: "Cotizar servicio", icon: "document", subtitle: "Obtén una cotización rápida y sin compromiso." },
  { id: "w2", title: "Agenda tu cita", icon: "calendar", subtitle: "Programa fecha y hora con el taller" },
  { id: "w3", title: "Factura bajo demanda", icon: "reviews", subtitle: "Solicita tu CFDI tras el servicio" },
];

export default async function SmartcardDesignPreview() {
  if (!isTestEnv()) notFound();
  const session = await auth();
  if (!session?.user.organizationId) redirect("/login");
  const lang = await getServerLang();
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
