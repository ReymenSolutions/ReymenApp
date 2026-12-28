import { WOLF_PUBLIC_ADDRESS, WOLF_PUBLIC_PHONE, workshopBusiness } from "@/lib/workshop/business";
import classicCss from "@/components/loyalty/ClassicLoyaltyCard.module.css";
import { LoyaltyBusinessFooter } from "@/components/loyalty/LoyaltyBusinessFooter";
import premiumCss from "@/components/loyalty/PremiumLoyaltyCard.module.css";
import { WolfLoyaltyDetails } from "@/components/loyalty/WolfLoyaltyDetails";
import { loyaltyBranding } from "@/lib/loyalty/branding";
import { prisma } from "@/lib/prisma";
import { MemberProgramChoice } from "@/components/loyalty/MemberProgramChoice";
import type { Metadata } from "next";
import QRCode from "qrcode";
import { Gift, PartyPopper, Smartphone, Wallet } from "lucide-react";
import { getPublicCard } from "@/lib/loyalty/service";
import { progressOf } from "@/lib/loyalty/cycle";
import { firstName, memberCardPath, TOKEN_PATTERN } from "@/lib/loyalty/token";
import { getWalletAvailability } from "@/lib/loyalty/wallet";
import { WALLET_ERROR_CODES, type WalletErrorCode } from "@/lib/loyalty/wallet-route";
import { getAppUrl } from "@/lib/app-url";
import { getServerLang } from "@/lib/i18n-server";
import { pickDict } from "@/lib/i18n-dict";
import { loyaltyStrings } from "@/lib/i18n-loyalty";
import { shortDate } from "@/lib/loyalty/format";
import { LoyaltyCardFace } from "@/components/loyalty/LoyaltyCardFace";
import { PublicMessage, PublicShell } from "@/components/loyalty/PublicShell";

// La tarjeta es personal: no se indexa y no manda el token como Referer a otros sitios.
export const metadata: Metadata = { title: "Mi tarjeta de lealtad", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function LoyaltyCardPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; token: string }>;
  searchParams: Promise<{ wallet?: string | string[] }>;
}) {
  const [{ slug, token }, query, lang] = await Promise.all([params, searchParams, getServerLang()]);
  const walletError = WALLET_ERROR_CODES.find((c) => c === query.wallet) as WalletErrorCode | undefined;
  const L = pickDict(loyaltyStrings, lang);
  const card = TOKEN_PATTERN.test(token) ? await getPublicCard(slug, token) : null;
  if (!card) return <PublicMessage text={L.cardNotFound} />;

  const { org, program, member } = card;
  const brand = loyaltyBranding(org, program);
  const programs = await prisma.loyaltyProgram.findMany({ where: { organizationId: org.id, status: "ACTIVE" }, select: { id: true, name: true } });
  const p = progressOf(member.cycleVisits, program.rule.visitGoal);
  const url = `${getAppUrl()}${memberCardPath(org.slug, token)}`;
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: "M" });
  const wallet = getWalletAvailability();
  const reward = member.availableRewards[0] ?? null;

  const premium = brand.theme.cardTemplate === "premium";
  const choice = (programs.length > 1 || !member.isSelected || !programs.some((p) => p.id === program.id)) ? (
    <MemberProgramChoice slug={slug} token={token} current={program.id} selected={member.isSelected} programs={programs} lang={lang} theme={brand.theme} />
  ) : null;

  const walletLinks = <>
          {wallet.apple && (
            <a href={`${memberCardPath(org.slug, token)}/wallet/apple`} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-black text-sm font-semibold text-white">
              <Wallet className="h-4 w-4" aria-hidden="true" /> {L.walletApple}
            </a>
          )}
          {wallet.google && (
            <a href={`${memberCardPath(org.slug, token)}/wallet/google`} className="mx-auto block w-fit rounded-full p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/icons/wallet/google-wallet-badge-${lang === "es" ? "es" : "en"}.svg`} alt={L.walletGoogle} width={lang === "es" ? 239 : 199} height={55} className="h-[55px] w-auto" />
            </a>
          )}
  </>;

  const wolf = brand.wolf ? await workshopBusiness(org.id, lang === "en" ? "en" : "es") : null;
  return (
    <PublicShell wolfBlack={brand.wolf && premium} unified={premium} businessName={org.name} logoUrl={brand.logoUrl} theme={brand.theme}>
      {/* Tarjeta */}
      <LoyaltyCardFace
        size="lg"
        visualIdentity={brand.wolf && premium ? "wolf-black" : undefined}
        lang={lang}
        businessName={org.name}
        memberLabel={brand.wolf && premium ? `Nº WOLF-${member.reference}` : `Nº ${member.reference}`}
        memberSince={L.memberSince(shortDate(member.createdAt, lang))}
        rewardName={reward?.rewardName || program.rule.rewardName}
        rewardAvailable={!!reward}
        quote={brand.wolf ? "Mecánica que te respalda" : program.rule.rewardHeadline}
        style={brand.theme}
        logoUrl={brand.logoUrl}
        topLabel={program.name}
        greeting={!premium || brand.wolf ? firstName(member.name) : L.hello(firstName(member.name))}
        headline={L.visitsOf(p.current, p.goal)}
        current={p.current}
        goal={p.goal}
        footer={
          !reward ? (
            <span className="font-semibold">
              {L.remainingVisits(p.remaining)} <span className="font-normal">· {program.rule.rewardName}</span>
            </span>
          ) : null
        }
      />

      {choice}
      {member.deficitVisits > 0 && <p role="status" className="mx-6 my-4 text-sm">{lang === "es" ? `Visitas por compensar tras cancelaciones: ${member.deficitVisits}.` : `Visits to replace after cancellations: ${member.deficitVisits}.`}</p>}
      {reward && (
        <div className={premium ? premiumCss.availableRewardBox : classicCss.availableRewardBox}>
          <PartyPopper className="mx-auto h-8 w-8" aria-hidden="true" />
          <p className="mt-1 text-lg font-bold">{L.rewardReadyTitle}</p>
          <p className="text-base">{reward.rewardName}</p>
          <p className="mt-1 inline-block rounded-full bg-white/20 px-3 py-0.5 text-xs font-semibold">{L.rewardReadyStatus}</p>
          {member.availableRewards.length > 1 && <p className="mt-1 text-xs">+{member.availableRewards.length - 1}</p>}
        </div>
      )}

      <div className={premium ? premiumCss.qrSection : classicCss.qrSection}>
        {(!premium || brand.wolf) && <p className="mb-4 text-sm">{L.showQr}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt={L.qrAlt} width={220} height={220} className={premium ? premiumCss.qrImage : classicCss.qrImage} />
        {premium && !brand.wolf && <p className="mt-2 text-sm text-slate-500">{L.showQr}</p>}

        <div className={premium ? premiumCss.qrReward : classicCss.qrReward}>
          {premium && <Gift className="h-4 w-4" aria-hidden="true" />}
          <span>
            {(!premium || brand.wolf) ? (lang === "es" ? "Tu recompensa" : "Your reward") : premium ? (reward ? (lang === "es" ? "Recompensa disponible" : "Reward available") : (lang === "es" ? "Próxima recompensa" : "Next reward")) : L.rewardLabel}: <strong>{premium && reward ? reward.rewardName : program.rule.rewardName}</strong>
            {program.rule.rewardDescription ? (brand.wolf && premium ? <small className={premiumCss.rewardDescription}>{program.rule.rewardDescription}</small> : ` — ${program.rule.rewardDescription}`) : ""}
          </span>
        </div>

        {/* Se conservan proveedores y rutas. Clásica agrupa la presentación; sin credenciales, el botón está deshabilitado. */}
        <div className="mt-5 space-y-2">
          {walletError && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {walletError === "limited" ? L.walletErrorLimited : walletError === "not_configured" ? L.walletErrorNotConfigured : L.walletErrorUnavailable}
            </p>
          )}
          {premium ? walletLinks : (wallet.apple || wallet.google) ? <details>
            <summary className={classicCss.walletButton}><Wallet size={17} aria-hidden="true" />{lang === "es" ? "Agregar a Wallet" : "Add to Wallet"}</summary>
            <div className={classicCss.walletOptions}>{walletLinks}</div>
          </details> : <button type="button" disabled className={classicCss.walletButton}>{lang === "es" ? "Agregar a Wallet" : "Add to Wallet"}</button>}
          {premium && <p className="flex items-start justify-center gap-1.5 pt-1 text-xs text-slate-500">

            <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {L.walletSaveTip}
          </p>}
        </div>

        <p className="mt-5 text-xs text-slate-400">
          {L.memberSince(shortDate(member.createdAt, lang))}
          {member.redeemedCount > 0 ? ` · ${L.redeemedSoFar(member.redeemedCount)}` : ""}
        </p>
      </div>
      {!premium ? <LoyaltyBusinessFooter name={org.name} /> : wolf && <WolfLoyaltyDetails lang={lang} phone={wolf.phone ?? WOLF_PUBLIC_PHONE} address={wolf.address ?? WOLF_PUBLIC_ADDRESS} hours={wolf.hours} joined={premium} />}
    </PublicShell>
  );
}
