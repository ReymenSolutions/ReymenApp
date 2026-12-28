import type { CSSProperties } from "react";
import { Gift } from "lucide-react";
import { cardStyle, contrast, isHexColor } from "@/lib/loyalty/card-style";
import { premiumProgress, type PremiumCardProps } from "./PremiumLoyaltyCard";
import css from "./ClassicLoyaltyCard.module.css";

export function classicTokens(input: PremiumCardProps["style"]): CSSProperties {
  const s = cardStyle({ ...input, cardAccent: input.cardAccent || "#FF6B1A" });
  const base = isHexColor(input.cardColor) ? input.cardColor : "#123A7A";
  return {
    "--brand-color": s.accent,
    "--brand-contrast": s.onAccent,
    "--brand-text": contrast(s.accent, "#0A1E4A") >= 4.5 ? s.accent : "#FFFFFF",
    "--card-bg": s.dark ? base : `color-mix(in srgb, ${base} 30%, #050D1A)`,
  } as CSSProperties;
}

export function ClassicLoyaltyCard(p: PremiumCardProps) {
  const progress = premiumProgress(p.current, p.goal);
  const es = p.lang !== "en";
  const name = p.businessName || p.topLabel;
  return <section className={css.card} style={classicTokens(p.style)} aria-label={p.topLabel}>
    <div className={css.header}>
      <div className={css.business}>
        {p.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.logoUrl} alt={name} className={css.logo} />
        ) : <span className={css.initial} aria-hidden="true">{Array.from(name.trim())[0]?.toUpperCase()}</span>}
        <p className={css.businessName}>{name}</p>
      </div>
      <div className={css.badge}><strong>{es ? "TARJETA DE LEALTAD" : "LOYALTY CARD"}</strong>{es ? "MIEMBRO" : "MEMBER"}</div>
    </div>
    <div className={css.member}>
      <p className={css.name}>{p.greeting}</p>
      {(p.memberLabel || p.memberSince) && <p className={css.reference}>{[p.memberLabel,p.memberSince].filter(Boolean).join(" · ")}</p>}
      <p className={css.counter}><span className={css.current}>{p.headline.match(/^\d+/)?.[0]}</span>{p.headline.replace(/^\d+/, "")}</p>
      <div className={css.progressRow}>
        <div className={css.track} role="progressbar" aria-label={es ? "Visitas acumuladas" : "Visit progress"} aria-valuemin={0} aria-valuemax={progress.goal} aria-valuenow={progress.current}>
          <div className={css.fill} style={{ width: `${progress.percent}%` }} />
        </div><span className={css.percent}>{progress.percent}%</span>
      </div>
      <p className={css.remaining}>{es ? `Te faltan ${progress.remaining} visitas` : `${progress.remaining} visits to go`}</p>
    </div>
    <div className={css.reward}><Gift size={17} aria-hidden="true" /><div><strong>{es ? "RECOMPENSA" : "REWARD"}</strong> · {p.rewardName || p.footer || p.title || p.topLabel}</div></div>
  </section>;
}
