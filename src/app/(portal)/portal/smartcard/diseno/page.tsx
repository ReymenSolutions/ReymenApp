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
      <p className="mt-6 text-sm"><Link href="/portal/smartcard" className="text-blue-800 underline">{es ? "Volver a SmartCard" : "Back to SmartCard"}</Link></p>
    </section>
  );
}
