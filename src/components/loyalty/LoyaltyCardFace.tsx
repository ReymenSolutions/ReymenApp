import { ClassicLoyaltyCard } from "./ClassicLoyaltyCard";
import { PremiumLoyaltyCard, type PremiumCardProps } from "./PremiumLoyaltyCard";
// Frente de la tarjeta de lealtad (lo que ve el cliente). Lo usan la vista
// previa del programa y la tarjeta pública, así se ven idénticas. Sin hooks:
// sirve en servidor y en cliente.

import {
  Beer,
  Car,
  Coffee,
  Croissant,
  Dumbbell,
  Gift,
  Heart,
  IceCreamCone,
  PawPrint,
  Pizza,
  Sandwich,
  Scissors,
  ShoppingBag,
  Sparkles,
  Star,
  Utensils,
  Wine,
  type LucideIcon,
} from "lucide-react";
import { cardStyle, type CardIconKey } from "@/lib/loyalty/card-style";

export const CARD_ICON_COMPONENTS: Record<CardIconKey, LucideIcon> = {
  coffee: Coffee,
  utensils: Utensils,
  pizza: Pizza,
  croissant: Croissant,
  "ice-cream": IceCreamCone,
  beer: Beer,
  wine: Wine,
  sandwich: Sandwich,
  scissors: Scissors,
  sparkles: Sparkles,
  dumbbell: Dumbbell,
  "shopping-bag": ShoppingBag,
  "paw-print": PawPrint,
  car: Car,
  heart: Heart,
  star: Star,
  gift: Gift,
};

export function LoyaltyCardFace({
  style: styleInput,
  logoUrl,
  topLabel,
  title,
  greeting,
  headline,
  current,
  goal,
  footer,
  quote,
  ...personal
}: {
  style: { cardTemplate?: string | null; cardColor?: string | null; cardAccent?: string | null; cardIcon?: string | null };
  /** Línea pequeña arriba (negocio o programa). */
  logoUrl?: string | null;
  topLabel: string;
  title?: string | null;
  greeting: string;
  /** "7 / 10 visitas". */
  headline: string;
  current: number;
  goal: number;
  footer?: React.ReactNode;
  quote?: string | null;
  size?: "md" | "lg";
} & Pick<PremiumCardProps, "visualIdentity" | "lang" | "businessName" | "memberLabel" | "memberSince" | "detail" | "rewardName" | "rewardAvailable">) {
  const s = cardStyle(styleInput);
  const Icon = CARD_ICON_COMPONENTS[s.icon];
  if (styleInput.cardTemplate === "premium") return <PremiumLoyaltyCard {...personal} style={styleInput} fallbackIcon={<Icon size={42} />} logoUrl={logoUrl} topLabel={topLabel} title={title} greeting={greeting} headline={headline} current={current} goal={goal} footer={footer} quote={quote} />;

  return <ClassicLoyaltyCard {...personal} style={styleInput} logoUrl={logoUrl} topLabel={topLabel} title={title} greeting={greeting} headline={headline} current={current} goal={goal} footer={footer} quote={quote} />;
}
