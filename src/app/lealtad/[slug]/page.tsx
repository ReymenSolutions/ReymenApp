import { WOLF_PUBLIC_ADDRESS, WOLF_PUBLIC_PHONE, workshopBusiness } from "@/lib/workshop/business";
import { WolfLoyaltyDetails } from "@/components/loyalty/WolfLoyaltyDetails";
import { loyaltyBranding } from "@/lib/loyalty/branding";
import { EnrollmentProgramChoice } from "@/components/loyalty/EnrollmentProgramChoice";
import { prisma } from "@/lib/prisma";
import type { Metadata } from "next";
import { cardStyle } from "@/lib/loyalty/card-style";
import { LoyaltyCardFace } from "@/components/loyalty/LoyaltyCardFace";
import { resolvePublicProgram } from "@/lib/loyalty/service";
import { getServerLang } from "@/lib/i18n-server";
import { pickDict } from "@/lib/i18n-dict";
import { loyaltyStrings } from "@/lib/i18n-loyalty";
import { EnrollForm } from "@/components/loyalty/EnrollForm";
import { PublicShell, PublicMessage } from "@/components/loyalty/PublicShell";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const resolved = await resolvePublicProgram(slug);
  return { title: resolved ? `${resolved.program.name} · ${resolved.org.name}` : "Lealtad" };
}

// Página pública de inscripción: /lealtad/<negocio>[?suc=<sucursal>]. Sirve
// como destino de un QR impreso, la mesa, el ticket, redes, WhatsApp, NFC o
// una SmartCard. No requiere sesión (ver src/proxy.ts).
export default async function LoyaltyEnrollPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ suc?: string; program?: string }> }) {
  const [{ slug }, { suc, program: programId }, lang] = await Promise.all([params, searchParams, getServerLang()]);
  const L = pickDict(loyaltyStrings, lang);
  const resolved = await resolvePublicProgram(slug, programId);
  if (!resolved) return <PublicMessage text={L.programUnavailable} />;
  const { org, program } = resolved;
  const brand = loyaltyBranding(org, program);
  const programs = await prisma.loyaltyProgram.findMany({ where: { organizationId: org.id, status: "ACTIVE" }, select: { id: true, name: true } });
  const style = cardStyle(brand.theme);
  const wolfBlack = brand.wolf && brand.theme.cardTemplate === "premium";

  const wolf = brand.wolf ? await workshopBusiness(org.id, lang === "en" ? "en" : "es") : null;
  return (
    <PublicShell wolfBlack={wolfBlack} businessName={org.name} logoUrl={brand.logoUrl} theme={brand.theme}>
      <div className="rounded-2xl bg-white p-6 text-center">
        <h1 className="text-2xl font-bold text-slate-900">{L.joinTitle(program.name)}</h1>
        <p className="mt-1 text-sm text-slate-500">{program.description || L.joinSubtitle}</p>
      </div>
      {/* Así se verá su tarjeta: mismo diseño que eligió el negocio. */}
      <div className={wolfBlack ? "pt-4" : "px-6 pt-4"}>
        <LoyaltyCardFace
          visualIdentity={wolfBlack ? "wolf-black" : undefined}
          lang={lang}
          businessName={org.name}
          rewardName={program.rule.rewardName}
          style={brand.theme}
          logoUrl={brand.logoUrl}
          topLabel={org.name}
          title={program.name}
          greeting={L.yourCardPreview}
          headline={L.visitsOf(0, program.rule.visitGoal)}
          current={0}
          goal={program.rule.visitGoal}
          footer={L.joinRule(program.rule.visitGoal, program.rule.rewardName)}
          quote={brand.wolf ? "Mecánica que te respalda" : program.rule.rewardHeadline}
        />
      </div>
      {programs.length > 1 && <EnrollmentProgramChoice key={program.id} slug={org.slug} branch={suc} current={program.id} programs={programs} lang={lang} theme={brand.theme} />}
      <div className="rounded-2xl bg-white p-6 text-slate-900">
        {program.status === "ACTIVE" ? (
          <EnrollForm programId={program.id} orgSlug={org.slug} businessName={org.name} branch={suc && suc.length <= 40 ? suc : null} accent={style.accent} onAccent={style.onAccent} />
        ) : (
          <p className="rounded-xl bg-amber-50 p-4 text-center text-sm text-amber-800">{L.programPausedPublic}</p>
        )}
      </div>
      {wolf && <WolfLoyaltyDetails lang={lang} phone={wolf.phone ?? WOLF_PUBLIC_PHONE} address={wolf.address ?? WOLF_PUBLIC_ADDRESS} hours={wolf.hours} />}
    </PublicShell>
  );
}
