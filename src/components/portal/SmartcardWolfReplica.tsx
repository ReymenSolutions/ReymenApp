"use client";

import { ChevronRight, Globe, Link as LinkIcon, Mail, MapPin, Phone, ShoppingCart } from "lucide-react";
import type { ProfileProduct } from "@/lib/smartcard-products";
import type { CardPreviewData, CardPreviewLink } from "./SmartcardCardPreview";
import { SmartcardCardFrame } from "./SmartcardCardFrame";

/**
 * Réplica de la plantilla personalizada de Taller Wolf (smartcard-public apps/public
 * WolfProfileView): mismas medidas, colores e íconos, con los datos que se editan. Solo se usa
 * cuando el tema tiene layout «wolf». El avatar es siempre el lobo del logo oficial.
 * Si allá cambia el diseño, hay que actualizar esto.
 */
const RED = "#E11D2E";
const BUTTON_BG = "#1C1C21";
const WHITE = "#FFFFFF";
/** Con enlace (la vista del taller) el botón se puede tocar; sin él es solo dibujo. */
function Tap({ href, download, style, children }: { href?: string; download?: string; style: React.CSSProperties; children: React.ReactNode }) {
  if (!href) return <span style={style}>{children}</span>;
  return <a href={href} download={download} {...(href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})} style={{ ...style, textDecoration: "none" }}>{children}</a>;
}
const CTA_RED = "#B5212F";
const ICON_RED = "#B82A2E";
const WOLF_IMAGE = "/taller-wolf-lobo.webp";
const WOLF_TEMPLATE_VERSION = "2.1.0";
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI", Roboto, Inter, system-ui, sans-serif';
const NOISE =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='320'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.012' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.09 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";
const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.035 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E\")";

function IconWhatsapp({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 1.6a10.3 10.3 0 0 0-8.9 15.5L1.7 22.4l5.4-1.4A10.3 10.3 0 1 0 12 1.6z" fill="#25D366" stroke="#FFFFFF" strokeWidth="1.3" strokeLinejoin="round" />
      <path
        transform="translate(2.1 2.0) scale(0.83)"
        fill="#FFFFFF"
        d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2-1.42.25-.69.25-1.29.18-1.41-.08-.13-.28-.2-.57-.35z"
      />
    </svg>
  );
}

function IconStarOutline({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.8l2.75 5.95 6.5.75-4.8 4.5 1.3 6.45L12 17.2l-5.75 3.25 1.3-6.45-4.8-4.5 6.5-.75z" />
    </svg>
  );
}

function IconCalendar({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
      <path d="M8 2.5v4M16 2.5v4M3 9.5h18" />
      <path d="M7.6 13.3h.01M12 13.3h.01M16.4 13.3h.01M7.6 17h.01M12 17h.01M16.4 17h.01" strokeWidth="2.4" />
    </svg>
  );
}

function IconDocument({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2.5H6.5a1.8 1.8 0 0 0-1.8 1.8v15.4a1.8 1.8 0 0 0 1.8 1.8h11a1.8 1.8 0 0 0 1.8-1.8V7.8z" />
      <path d="M14 2.5v5.3h5.3M8.5 10.5h3M8.5 13.5h7M8.5 16.5h7M8.5 19h5" />
    </svg>
  );
}

function IconBookmark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 2.8h12v18.4l-6-4.6-6 4.6z" />
    </svg>
  );
}

function IconPin({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fillRule="evenodd" fill="#C93340" d="M12 1.5a7.6 7.6 0 0 0-7.6 7.6c0 5.6 7.6 13.4 7.6 13.4s7.6-7.8 7.6-13.4A7.6 7.6 0 0 0 12 1.5zm0 10.4a2.8 2.8 0 1 1 0-5.6 2.8 2.8 0 0 1 0 5.6z" />
    </svg>
  );
}

function WolfGlyph({ icon, size, fallback = "link" }: { icon?: string | null; size: number; fallback?: "link" | "document" }) {
  switch (icon) {
    case "calendar":
      return <IconCalendar size={size} />;
    case "document":
      return <IconDocument size={size} />;
    case "reviews":
      return <IconStarOutline size={size} />;
    case "whatsapp":
      return <IconWhatsapp size={size} />;
    case "phone":
      return <Phone size={size} color="#FFFFFF" aria-hidden="true" />;
    case "email":
      return <Mail size={size} color="#FFFFFF" aria-hidden="true" />;
    case "maps":
      return <MapPin size={size} color="#FFFFFF" aria-hidden="true" />;
    case "shopping":
      return <ShoppingCart size={size} color="#FFFFFF" aria-hidden="true" />;
    default:
      return fallback === "document" ? <IconDocument size={size} /> : <LinkIcon size={size} color="#FFFFFF" aria-hidden="true" />;
  }
}

export function WolfCardReplica({ data, links, products, lang, caption }: { data: CardPreviewData; links: CardPreviewLink[]; products: ProfileProduct[]; lang: "es" | "en"; caption: boolean }) {
  const t = (es: string, en: string) => (lang === "es" ? es : en);
  const [primary, ...rest] = links;
  const line = (fontSize: number, color: string, marginTop: number): React.CSSProperties => ({ margin: `${marginTop}px 0 0`, fontSize, lineHeight: 1.3, color, textAlign: "center" });
  const contacts = [
    data.phone?.trim() && { key: "call", href: data.actions?.call, label: t("Llamar", "Call"), icon: <Phone size={21} color="#FFFFFF" strokeWidth={1.75} aria-hidden="true" /> },
    data.whatsapp?.trim() && { key: "wa", href: data.actions?.whatsapp, label: "WhatsApp", icon: <IconWhatsapp size={23} /> },
    data.email?.trim() && { key: "mail", href: data.actions?.email, label: t("Correo", "Email"), icon: <Mail size={22} color="#FFFFFF" strokeWidth={1.75} aria-hidden="true" /> },
  ].filter(Boolean) as { key: string; href?: string; label: string; icon: React.ReactNode }[];
  return (
    <SmartcardCardFrame
      label={t("Vista previa de la tarjeta", "Card preview")}
      scrollerStyle={{ backgroundColor: "#08080A", backgroundImage: `${NOISE}, ${GRAIN}` }}
      cardStyle={{
        color: "#FFFFFF",
        fontFamily: FONT,
        padding: "19.5px 17px 28px",
        borderRadius: "22px 22px 0 0",
        backgroundColor: "#0E0E13",
        backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.012), rgba(255,255,255,0)), ${NOISE}, ${GRAIN}`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
      }}
      caption={
        caption && (
          <figcaption className="mt-2 text-center text-[11px] text-slate-500">
            {t("Réplica de la tarjeta con lo que estás editando.", "Replica of the card with what you're editing.")}
          </figcaption>
        )
      }
    >
            <span style={{ position: "relative", display: "block", width: 96, height: 96 }}>
              <span style={{ display: "block", width: "100%", height: "100%", borderRadius: 9999, padding: 3, background: "linear-gradient(180deg, #38383C 0%, #1D1A1C 55%, #161315 100%)", border: "1px solid rgba(255,255,255,0.16)", boxShadow: "0 10px 26px rgba(0,0,0,0.55)" }}>
                <span style={{ display: "block", width: "100%", height: "100%", borderRadius: 9999, border: "2px solid #C7343E", padding: 1 }}>
                  <span style={{ display: "block", width: "100%", height: "100%", borderRadius: 9999, overflow: "hidden", background: "radial-gradient(circle at 50% 40%, #2B2B2E 0%, #1A1A1C 55%, #0E0E10 100%)" }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={WOLF_IMAGE} alt="" width={82} height={82} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  </span>
                </span>
              </span>
              {data.website?.trim() && (
                <span aria-hidden="true" style={{ position: "absolute", right: -1, bottom: -1, width: 30, height: 30, borderRadius: 9999, background: "#5A8BAE", border: "2px solid #0F0F13", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Globe size={18} color="#FFFFFF" strokeWidth={1.75} />
                </span>
              )}
            </span>

            <p style={{ margin: "10.3px 0 0", fontSize: 35, fontWeight: 700, letterSpacing: "-0.015em", lineHeight: 1, textAlign: "center" }}>{data.displayName.trim() || t("Tu nombre", "Your name")}</p>
            {data.website?.trim() && <p style={line(13.5, "#C2C3CA", 3.2)}>{t("Toca el lobo • Visita nuestra web", "Tap the wolf • Visit our website")}</p>}
            {data.jobTitle?.trim() && <p style={line(13.6, "#D0D3D9", 5.5)}>{data.jobTitle}</p>}
            {data.address?.trim() && <p style={line(12.2, "#C4C6CC", 4.6)}>{data.address}</p>}
            {data.phoneLabel && <p style={{ ...line(16, WHITE, 6), fontWeight: 700 }}>{data.phoneLabel}</p>}
            {data.bio?.trim() && <p style={line(12.5, "#C2C3CA", 6.6)}>{data.bio}</p>}

            {contacts.length > 0 && (
              <div style={{ width: "100%", display: "grid", gridTemplateColumns: `repeat(${contacts.length}, minmax(0, 1fr))`, gap: 20, marginTop: 11 }}>
                {contacts.map((b) => (
                  <Tap key={b.key} href={b.href} style={{ color: WHITE, height: 46, borderRadius: 10, background: BUTTON_BG, border: `1px solid ${RED}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2 }}>
                    {b.icon}
                    <span style={{ fontSize: 13.5, fontWeight: 500, lineHeight: 1.1 }}>{b.label}</span>
                  </Tap>
                ))}
              </div>
            )}
            <Tap href={data.actions?.save} download="taller-wolf.vcf" style={{ color: WHITE, backgroundColor: "#121217", marginTop: 10, width: "100%", height: 37, borderRadius: 10, border: `1px solid ${RED}`, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
              <IconBookmark size={17} />
              <span style={{ fontSize: 15, fontWeight: 700 }}>{t("Guardar contacto", "Save contact")}</span>
            </Tap>
            <p style={line(11.3, "#BFBEC5", 3.4)}>{t("Se guarda en tu teléfono en 1 toque", "Saves to your phone in one tap")}</p>

            {primary && (
              <div style={{ width: "100%", marginTop: 11.2 }}>
                <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.2, fontWeight: 500, letterSpacing: "0.01em", textTransform: "uppercase", color: "#95838B" }}>{t("Enlaces", "Links")}</p>
                <Tap href={primary.href} style={{ color: WHITE, backgroundColor: CTA_RED, marginTop: 5.6, width: "100%", height: 49, borderRadius: 12, backgroundImage: `linear-gradient(180deg, #BB2332, ${CTA_RED} 60%, #AE1F2D)`, boxShadow: "0 6px 16px rgba(181,33,47,0.18), inset 0 1px 0 rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                  <WolfGlyph icon={primary.icon} size={23} fallback="document" />
                  <span style={{ fontSize: 18.5, fontWeight: 700, letterSpacing: "-0.01em" }}>{primary.title}</span>
                </Tap>
                {primary.subtitle && <p style={line(12, "#BDBFC3", 5.6)}>{primary.subtitle}</p>}
                {rest.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 15.5, marginTop: 26.5 }}>
                    {rest.map((l) => (
                      <Tap key={l.id} href={l.href} style={{ color: WHITE, display: "flex", alignItems: "center", gap: 10, minHeight: 56.5, padding: "9px 14px 9px 8px", borderRadius: 13, backgroundColor: "#1B1B20" }}>
                        <span style={{ width: 38, height: 38, flexShrink: 0, borderRadius: 9, background: ICON_RED, display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <WolfGlyph icon={l.icon} size={22} />
                        </span>
                        <span style={{ flexGrow: 1, minWidth: 0 }}>
                          <span style={{ display: "block", fontSize: 17.5, fontWeight: 700, lineHeight: 1.2 }}>{l.title}</span>
                          {l.subtitle && <span style={{ display: "block", marginTop: 1, fontSize: 12.5, fontWeight: 600, lineHeight: 1.25 }}>{l.subtitle}</span>}
                        </span>
                        <ChevronRight size={20} color="#9A9AA0" aria-hidden="true" />
                      </Tap>
                    ))}
                  </div>
                )}
              </div>
            )}

            {products.length > 0 && (
              <div style={{ width: "100%", marginTop: 16, display: "grid", gridTemplateColumns: products.length > 1 ? "repeat(2, minmax(0, 1fr))" : "1fr", gap: 10 }}>
                {products.map((p) => (
                  <span key={p.id} style={{ display: "flex", flexDirection: "column", gap: 3, padding: "10px 12px 12px", borderRadius: 13, background: "rgba(255,255,255,0.055)" }}>
                    {p.priceLabel && <span style={{ fontSize: 15, fontWeight: 800 }}>{p.priceLabel}</span>}
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{p.title}</span>
                    {p.subtitle && <span style={{ fontSize: 12, color: "#C4C6CC" }}>{p.subtitle}</span>}
                  </span>
                ))}
              </div>
            )}

            {(data.address?.trim() || data.mapsUrl?.trim()) && (
              <Tap href={data.actions?.maps} style={{ color: WHITE, backgroundColor: "#121217", width: "100%", marginTop: 8.7, height: 42, borderRadius: 11, border: "1.5px solid #7A7A80", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                <IconPin size={21} />
                <span style={{ fontSize: 17, fontWeight: 700 }}>{t("Cómo llegar", "Get directions")}</span>
              </Tap>
            )}
            {data.warranty && <p style={line(9.5, "#B4B5BC", 8.2)}>{data.warranty}</p>}
            <p style={line(11, "#B3B4BB", 13.5)}>
              {t("Creado con Reymen", "Made with Reymen")} • v{WOLF_TEMPLATE_VERSION} • {t("Reportar problema", "Report a problem")}
            </p>
    </SmartcardCardFrame>
  );
}
