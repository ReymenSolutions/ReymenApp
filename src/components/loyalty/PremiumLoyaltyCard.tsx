import type { CSSProperties, ReactNode } from "react";
import { Gift } from "lucide-react";
import { cardStyle } from "@/lib/loyalty/card-style";
import css from "./PremiumLoyaltyCard.module.css";

export interface PremiumCardProps {
  style: { cardColor?: string | null; cardAccent?: string | null; cardIcon?: string | null };
  visualIdentity?: "wolf-black";
  logoUrl?: string | null;
  fallbackIcon?: ReactNode;
  topLabel: string;
  businessName?: string;
  title?: string | null;
  greeting: string;
  headline: string;
  current: number;
  goal: number;
  footer?: ReactNode;
  quote?: string | null;
  lang?: string;
  memberLabel?: string;
  memberSince?: string;
  detail?: string;
  rewardName?: string;
  rewardAvailable?: boolean;
}

export function premiumProgress(current: number, goal: number) {
  const safeGoal = Number.isFinite(goal) && goal > 0 ? goal : 1;
  const safeCurrent = Number.isFinite(current) ? Math.max(0, Math.min(current, safeGoal)) : 0;
  return { percent: Math.round(safeCurrent / safeGoal * 100), current: safeCurrent, goal: safeGoal, remaining: Math.max(0, safeGoal - safeCurrent) };
}

export function PremiumLoyaltyCard(p: PremiumCardProps) {
  const s = cardStyle(p.visualIdentity === "wolf-black" ? { ...p.style, cardColor: "#111214", cardAccent: "#E30613" } : p.style);
  const progress = premiumProgress(p.current, p.goal);
  const es = p.lang !== "en";
  const variables = { "--card-base": s.base, "--card-ink": s.text, "--card-muted": s.muted, "--card-accent": s.accent, "--card-on-accent": s.onAccent, "--reward-ink": s.dark ? "#6EE7B7" : "#14532D", "--carbon-veil": s.dark ? "transparent" : "rgba(255,255,255,.75)" } as CSSProperties;
  return <section className={css.card} style={variables} aria-label={p.topLabel}>
    <div className={css.header}>
      {p.visualIdentity === "wolf-black" && p.logoUrl === "/taller-wolf-logo-transparente.webp" ? (
        <span className={css.wolfLockup} role="img" aria-label="Taller Wolf">
          {/* Both fragments use the official artwork, including its original lettering. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className={css.wolfHead}><img src={p.logoUrl} alt="" /></span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className={css.wolfWord}><img src={p.logoUrl} alt="" /></span>
        </span>
      ) : p.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.logoUrl} alt={p.businessName || p.topLabel} className={css.logo} />
      ) : <span aria-hidden="true">{p.fallbackIcon || <Gift size={42} />}</span>}
      <div className={css.identity}>
        <p className={css.business}>{p.visualIdentity === "wolf-black" ? "WOLF CLUB" : p.businessName || p.topLabel}</p>
        <p className={css.label}>{p.visualIdentity === "wolf-black" ? "BLACK MEMBER" : es ? "Tarjeta de lealtad" : "Loyalty card"}</p>
      </div>
    </div>
    {p.quote && <p className={css.quote}>{p.quote}</p>}
    <div className={css.divider}>
      <p className={css.name}>{p.greeting}</p>
      {p.detail && <p className={css.detail}>{p.detail}</p>}
      {(p.memberLabel || p.memberSince) && <p className={css.detail}>{[p.memberLabel, p.memberSince].filter(Boolean).join(" · ")}</p>}
      <p className={css.counter}>{p.headline}</p>
      <div className={css.progressRow}>
        <div className={css.track} role="progressbar" aria-label={es ? "Visitas acumuladas" : "Visit progress"} aria-valuemin={0} aria-valuemax={progress.goal} aria-valuenow={progress.current}>
          <div className={css.fill} style={{ width: `${progress.percent}%` }} />
        </div>
        <span className={css.percent}>{progress.percent}%</span>
      </div>
      <p className={css.remaining}>{es ? `Te faltan ${progress.remaining} visitas` : `${progress.remaining} visits to go`}</p>
    </div>
    <div className={`${css.divider} ${css.reward}`}>
      <Gift size={18} aria-hidden="true" />
      <div>{p.rewardName ? <><strong>{p.visualIdentity === "wolf-black" ? (es ? "RECOMPENSA · " : "REWARD · ") : p.rewardAvailable ? (es ? "Recompensa disponible" : "Reward available") : (es ? "Próxima recompensa" : "Next reward")}</strong>{p.visualIdentity !== "wolf-black" && <br />}{p.rewardName}</> : p.footer || p.title || p.topLabel}</div>
    </div>
  </section>;
}
