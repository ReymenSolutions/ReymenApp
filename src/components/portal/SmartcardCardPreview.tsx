"use client";

import { Bookmark, CalendarDays, ChevronRight, FileText, Globe, Link as LinkIcon, Mail, MapPin, MessageCircle, Phone, ShoppingCart, Star } from "lucide-react";
import type { ProfileProduct } from "@/lib/smartcard-products";
import { cardPalette, type CardTokens } from "@/lib/smartcard-theme";
import { WolfCardReplica } from "./SmartcardWolfReplica";
import { SmartcardCardFrame } from "./SmartcardCardFrame";

/**
 * Réplica de la tarjeta pública (apps/public ProfileView en smartcard-public): mismo orden, mismos
 * colores derivados del tema y mismas formas, alimentada con lo que se está editando. El diseño real
 * lo dibuja la app pública; si allá cambia, hay que actualizar esto (el botón «Ver tarjeta real» abre
 * la publicada).
 */

export interface CardPreviewData {
  /** Garantía guardada en la configuración del taller; sin ella la tarjeta no promete ninguna. */
  warranty?: string;
  /** Teléfono escrito, para leerlo sin tocar «Llamar». */
  phoneLabel?: string;
  /** Destinos de los botones; solo la vista del taller los usa. */
  actions?: { call?: string; whatsapp?: string; email?: string; save?: string; maps?: string };
  displayName: string;
  jobTitle?: string;
  company?: string;
  bio?: string;
  photoUrl?: string;
  logoUrl?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  website?: string;
  address?: string;
  mapsUrl?: string;
  instagram?: string;
  facebook?: string;
  linkedin?: string;
  tiktok?: string;
  youtube?: string;
}

export interface CardPreviewLink {
  id: string;
  title: string;
  icon?: string | null;
  /** Línea secundaria opcional bajo el título (como `subtitle` en la tarjeta pública). */
  subtitle?: string | null;
  href?: string;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function LinkGlyph({ icon, color }: { icon?: string | null; color: string }) {
  const p = { size: 18, color, "aria-hidden": true } as const;
  switch (icon) {
    case "mercadolibre":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" />
          <path d="M7.5 15.5v-7l2.2 3.4 2.3-3.4v7M14.5 8.5v7h3" />
        </svg>
      );
    case "shopping":
      return <ShoppingCart {...p} />;
    case "reviews":
      return <Star {...p} />;
    case "calendar":
      return <CalendarDays {...p} />;
    case "document":
      return <FileText {...p} />;
    case "phone":
    case "whatsapp":
      return <Phone {...p} />;
    case "email":
      return <Mail {...p} />;
    case "maps":
      return <MapPin {...p} />;
    default:
      return <LinkIcon {...p} />;
  }
}

function Check({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function ReymenMark({ color }: { color: string }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <path d="M12 2l3 3-3 3-3-3zM19 9l3 3-3 3-3-3zM12 16l3 3-3 3-3-3zM5 9l3 3-3 3-3-3z" />
    </svg>
  );
}

export function SmartcardCardPreview({
  data,
  links,
  products,
  tokens,
  lang,
  caption = true,
}: {
  data: CardPreviewData;
  links: CardPreviewLink[];
  products: ProfileProduct[];
  tokens: CardTokens;
  lang: "es" | "en";
  /** false en la galería de diseño de TEST (no hay «lo que estás editando»). */
  caption?: boolean;
}) {
  if (tokens.layout === "wolf") return <WolfCardReplica data={data} links={links} products={products} lang={lang} caption={caption} />;
  const t = (es: string, en: string) => (lang === "es" ? es : en);
  const { accent, dark } = tokens;
  const c = cardPalette(tokens);
  const sectionTitle = { margin: "0 0 12px 2px", fontSize: 12, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: c.textLabel } as const;
  const row = { display: "flex", alignItems: "center", gap: 14, padding: "14px 16px", background: c.surface, border: `1px solid ${c.hairline}`, borderRadius: 16, boxShadow: c.shadow } as const;
  const iconCircle = (child: React.ReactNode) => (
    <span style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 9999, border: `1px solid color-mix(in srgb, ${accent} 45%, transparent)`, background: `color-mix(in srgb, ${accent} 8%, transparent)`, display: "flex", alignItems: "center", justifyContent: "center" }}>
      {child}
    </span>
  );

  const contacts = [
    data.phone?.trim() && { key: "call", label: t("Llamar", "Call"), icon: <Phone size={20} color={accent} aria-hidden="true" /> },
    data.whatsapp?.trim() && { key: "wa", label: "WhatsApp", icon: <MessageCircle size={20} color={accent} aria-hidden="true" /> },
    data.email?.trim() && { key: "mail", label: t("Correo", "Email"), icon: <Mail size={20} color={accent} aria-hidden="true" /> },
  ].filter(Boolean) as { key: string; label: string; icon: React.ReactNode }[];
  const socialCount = [data.instagram, data.facebook, data.linkedin, data.tiktok, data.youtube].filter((s) => s?.trim()).length;

  return (
    <SmartcardCardFrame
      label={t("Vista previa de la tarjeta", "Card preview")}
      scrollerStyle={{ background: c.pageBg }}
      cardStyle={{ background: c.pageBg, fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, system-ui, sans-serif" }}
      caption={
        caption && (
          <figcaption className="mt-2 text-center text-[11px] text-slate-500">
            {t("Réplica de la tarjeta con lo que estás editando. Los íconos de redes se muestran genéricos.", "Replica of the card with what you're editing. Social icons are shown generic.")}
          </figcaption>
        )
      }
    >
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 22px 36px" }}>
              <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 24 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: c.accentText, fontSize: 11, fontWeight: 700, letterSpacing: "0.12em" }}>
                  <ReymenMark color={c.accentText} />
                  REYMEN
                </span>
                {data.logoUrl?.trim() && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={data.logoUrl} alt="" style={{ height: 24, maxWidth: 110, objectFit: "contain" }} />
                )}
              </div>

              <div style={{ position: "relative", marginTop: 18, width: 112, height: 112, borderRadius: 9999, padding: 4, border: `2px solid ${accent}`, boxShadow: dark ? "0 10px 28px rgba(0,0,0,0.45)" : "0 10px 28px rgba(17,17,17,0.10)", flexShrink: 0 }}>
                {data.photoUrl?.trim() ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={data.photoUrl} alt="" style={{ width: "100%", height: "100%", borderRadius: 9999, objectFit: "cover", display: "block" }} />
                ) : (
                  <div style={{ width: "100%", height: "100%", borderRadius: 9999, background: accent, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 40, fontWeight: 500, color: c.onAccent }}>{initials(data.displayName)}</span>
                  </div>
                )}
                <span style={{ position: "absolute", right: 4, bottom: 8, width: 24, height: 24, borderRadius: 9999, background: accent, border: `2px solid ${c.pageBg}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Check size={12} color={c.onAccent} />
                </span>
              </div>

              <div style={{ marginTop: 20, textAlign: "center" }}>
                <p style={{ margin: 0, fontSize: 28, fontWeight: 700, color: c.textPrimary, letterSpacing: "-0.02em", lineHeight: 1.15 }}>{data.displayName.trim() || t("Tu nombre", "Your name")}</p>
                {data.jobTitle?.trim() && <p style={{ margin: "10px 0 0", fontSize: 13, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: c.accentText }}>{data.jobTitle}</p>}
                {data.company?.trim() && (
                  <p style={{ margin: "6px 0 0", fontSize: 14, color: c.textMuted, display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {data.company}
                    <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 9999, background: `color-mix(in srgb, ${accent} 16%, transparent)`, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                      <Check size={9} color={accent} />
                    </span>
                  </p>
                )}
              </div>

              {data.bio?.trim() && <p style={{ margin: "22px 0 0", fontSize: 15, lineHeight: 1.6, color: c.textMuted, textAlign: "center", maxWidth: 320 }}>{data.bio}</p>}

              {contacts.length > 0 && (
                <div style={{ display: "flex", gap: 22, marginTop: 28 }}>
                  {contacts.map((b) => (
                    <span key={b.key} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, width: 64 }}>
                      <span style={{ width: 56, height: 56, borderRadius: 9999, background: c.surface, border: `1px solid ${c.hairline}`, boxShadow: c.shadow, display: "flex", alignItems: "center", justifyContent: "center" }}>{b.icon}</span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: c.textLabel }}>{b.label}</span>
                    </span>
                  ))}
                </div>
              )}

              <span style={{ marginTop: 22, width: "100%", height: 54, borderRadius: 9999, background: accent, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, boxShadow: `0 8px 20px color-mix(in srgb, ${accent} 30%, transparent)` }}>
                <Bookmark size={18} color={c.onAccent} aria-hidden="true" />
                <span style={{ fontSize: 16, fontWeight: 700, color: c.onAccent }}>{t("Guardar contacto", "Save contact")}</span>
              </span>
              <span style={{ marginTop: 8, fontSize: 12, color: c.textMuted }}>{t("Se guarda en tu teléfono en 1 toque", "Saves to your phone in one tap")}</span>

              {links.length > 0 && (
                <div style={{ width: "100%", marginTop: 30 }}>
                  <p style={sectionTitle}>{t("Enlaces", "Links")}</p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {links.map((l) => (
                      <span key={l.id} style={row}>
                        {iconCircle(<LinkGlyph icon={l.icon} color={accent} />)}
                        <span style={{ flexGrow: 1, minWidth: 0 }}>
                          <span style={{ display: "block", fontSize: 15, fontWeight: 600, color: c.textPrimary, lineHeight: 1.3 }}>{l.title}</span>
                          {l.subtitle ? (
                            <span style={{ display: "block", marginTop: 2, fontSize: 13, color: c.textMuted, lineHeight: 1.35 }}>{l.subtitle}</span>
                          ) : l.icon === "reviews" ? (
                            <span aria-hidden="true" style={{ display: "flex", gap: 2, marginTop: 4 }}>
                              {[0, 1, 2, 3, 4].map((n) => <Star key={n} size={11} color="#D4A017" fill="#D4A017" />)}
                            </span>
                          ) : null}
                        </span>
                        <ChevronRight size={16} color={c.chevron} aria-hidden="true" />
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {products.length > 0 && (
                <div style={{ width: "100%", marginTop: 30 }}>
                  <p style={sectionTitle}>{t("Productos", "Products")}</p>
                  <div style={{ display: "grid", gridTemplateColumns: products.length > 1 ? "repeat(2, minmax(0, 1fr))" : "1fr", gap: 10 }}>
                    {products.map((p) => (
                      <span key={p.id} style={{ display: "flex", flexDirection: "column", background: c.surface, border: `1px solid ${c.hairline}`, borderRadius: 16, boxShadow: c.shadow, overflow: "hidden" }}>
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.imageUrl} alt="" style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", display: "block", background: c.hairline }} />
                        ) : (
                          <span style={{ width: "100%", aspectRatio: "4 / 3", display: "flex", alignItems: "center", justifyContent: "center", background: `color-mix(in srgb, ${accent} 8%, transparent)` }}>
                            <Globe size={22} color={accent} aria-hidden="true" />
                          </span>
                        )}
                        <span style={{ display: "flex", flexDirection: "column", gap: 3, padding: "10px 12px 12px" }}>
                          {p.priceLabel && <span style={{ fontSize: 15, fontWeight: 700, color: c.textPrimary }}>{p.priceLabel}</span>}
                          <span style={{ fontSize: 13, fontWeight: 600, color: c.textPrimary, lineHeight: 1.3 }}>{p.title}</span>
                          {p.subtitle && <span style={{ fontSize: 12, color: c.textMuted, lineHeight: 1.3 }}>{p.subtitle}</span>}
                          <span style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: c.accentText, display: "flex", alignItems: "center", gap: 4 }}>
                            {t("Ver detalles", "View details")} <ChevronRight size={12} color={c.accentText} aria-hidden="true" />
                          </span>
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {socialCount > 0 && (
                <div style={{ display: "flex", gap: 12, marginTop: 28 }}>
                  {Array.from({ length: socialCount }, (_, i) => (
                    <span key={i} style={{ width: 40, height: 40, borderRadius: 9999, background: c.surface, border: `1px solid ${c.hairline}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Globe size={16} color={c.textMuted} aria-hidden="true" />
                    </span>
                  ))}
                </div>
              )}

              {(data.address?.trim() || data.mapsUrl?.trim()) && (
                <span style={{ ...row, width: "100%", marginTop: 24 }}>
                  {iconCircle(<MapPin size={18} color={accent} aria-hidden="true" />)}
                  <span style={{ flexGrow: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 15, fontWeight: 600, color: c.textPrimary }}>{data.address?.trim() || t("Ver ubicación", "View location")}</span>
                    <span style={{ display: "block", fontSize: 13, color: c.textMuted, marginTop: 2 }}>{t("Abre en Maps", "Opens in Maps")}</span>
                  </span>
                  <ChevronRight size={16} color={c.chevron} aria-hidden="true" />
                </span>
              )}

              <p style={{ margin: "40px 0 0", fontSize: 11, color: c.textMuted, textAlign: "center" }}>
                {t("Creado con Reymen · Reportar problema", "Made with Reymen · Report a problem")}
              </p>
            </div>
    </SmartcardCardFrame>
  );
}
