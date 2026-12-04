import type { PublicProfile } from '@reymen/database'
import {
  IconPhone,
  IconMail,
  IconGlobe,
  IconMapPin,
  IconChevronRight,
  IconInstagram,
  IconFacebook,
  IconLinkedin,
  IconTiktok,
  IconYoutube,
  IconCart,
  IconMercadoLibre,
} from './icons'
import { PageBackground } from './PageBackground'

/**
 * Plantilla personalizada de Taller Wolf (dic 2026) — theme con layout 'wolf'. Replica el diseño
 * aprobado (medidas tomadas del mockup a 390 px de ancho). Mismos datos y mismas rutas de clic que
 * ProfileView (/c/{slug}/{kind}, /l/{id}, /api/vcard/{slug}, /feedback); solo cambia la presentación.
 * Mapeo de campos del perfil:
 *   display_name → nombre · job_title → línea de servicios · address → dirección · bio → horario
 *   website → «Toca el lobo • Visita nuestra web» (el avatar abre la web)
 *   primer enlace → botón rojo grande (su subtitle va debajo) · demás enlaces → filas con subtítulo
 * El avatar es siempre el lobo del logo oficial (public/taller-wolf-lobo.webp), no la foto del perfil.
 * Las demás plantillas no usan este componente.
 */
const RED = '#E11D2E' // contornos de 1 px (Llamar, WhatsApp, Correo, Guardar contacto)
const BUTTON_BG = '#1C1C21' // gris oscuro neutro: entre el fondo (#0E0E13) y el gris azulado anterior
const CTA_RED = '#B5212F' // relleno del botón principal (tono del diseño)
const ICON_RED = '#B82A2E' // cuadros de ícono de los enlaces
const WOLF_IMAGE = '/taller-wolf-lobo.webp'
const WOLF_FOOTER = 'Garantía 90 días / 5,000 km • Factura bajo demanda'
/** Versión de esta plantilla (la del diseño aprobado), no la de la app. */
export const WOLF_TEMPLATE_VERSION = '2.1.0'
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI", Roboto, Inter, system-ui, sans-serif'

// Textura de piedra muy tenue (ruido SVG en data URI; la CSP permite img-src data:).
const NOISE =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='320'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.012' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.09 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")"
const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.035 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E\")"

type IconFn = (props: { size?: number; color?: string }) => React.ReactNode

/** Logo de WhatsApp a color: burbuja verde con contorno y auricular blancos. */
function WolfIconWhatsapp({ size = 22 }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 1.6a10.3 10.3 0 0 0-8.9 15.5L1.7 22.4l5.4-1.4A10.3 10.3 0 1 0 12 1.6z" fill="#25D366" stroke="#FFFFFF" strokeWidth="1.3" strokeLinejoin="round" />
      <path
        transform="translate(2.1 2.0) scale(0.83)"
        fill="#FFFFFF"
        d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2-1.42.25-.69.25-1.29.18-1.41-.08-.13-.28-.2-.57-.35z"
      />
    </svg>
  )
}

function WolfIconStarOutline({ size = 20, color = '#FFFFFF' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.8l2.75 5.95 6.5.75-4.8 4.5 1.3 6.45L12 17.2l-5.75 3.25 1.3-6.45-4.8-4.5 6.5-.75z" />
    </svg>
  )
}

function WolfIconCalendar({ size = 20, color = '#FFFFFF' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
      <path d="M8 2.5v4M16 2.5v4M3 9.5h18" />
      <path d="M7.6 13.3h.01M12 13.3h.01M16.4 13.3h.01M7.6 17h.01M12 17h.01M16.4 17h.01" strokeWidth="2.4" />
    </svg>
  )
}

function WolfIconDocument({ size = 22, color = '#FFFFFF' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2.5H6.5a1.8 1.8 0 0 0-1.8 1.8v15.4a1.8 1.8 0 0 0 1.8 1.8h11a1.8 1.8 0 0 0 1.8-1.8V7.8z" />
      <path d="M14 2.5v5.3h5.3M8.5 10.5h3M8.5 13.5h7M8.5 16.5h7M8.5 19h5" />
    </svg>
  )
}

function WolfIconBookmark({ size = 18, color = '#FFFFFF' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 2.8h12v18.4l-6-4.6-6 4.6z" />
    </svg>
  )
}

function WolfIconPin({ size = 22, color = '#C93340' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fillRule="evenodd" fill={color} d="M12 1.5a7.6 7.6 0 0 0-7.6 7.6c0 5.6 7.6 13.4 7.6 13.4s7.6-7.8 7.6-13.4A7.6 7.6 0 0 0 12 1.5zm0 10.4a2.8 2.8 0 1 1 0-5.6 2.8 2.8 0 0 1 0 5.6z" />
    </svg>
  )
}

const LINK_ICONS: Record<string, IconFn> = {
  instagram: IconInstagram,
  facebook: IconFacebook,
  tiktok: IconTiktok,
  youtube: IconYoutube,
  linkedin: IconLinkedin,
  whatsapp: WolfIconWhatsapp,
  reviews: WolfIconStarOutline,
  phone: IconPhone,
  email: IconMail,
  maps: IconMapPin,
  mercadolibre: IconMercadoLibre,
  shopping: IconCart,
  calendar: WolfIconCalendar,
  document: WolfIconDocument,
}

function linkIcon(icon: string | null, size: number, fallback: IconFn = IconGlobe) {
  const Component = (icon && LINK_ICONS[icon]) || fallback
  return <Component size={size} color="#FFFFFF" />
}

export function WolfProfileView({ profile, slug, srcParam }: { profile: PublicProfile; slug: string; srcParam: string }) {
  const contactButtons = [
    profile.phone && { kind: 'call', label: 'Llamar', icon: <IconPhone size={21} color="#FFFFFF" /> },
    profile.whatsapp && { kind: 'whatsapp', label: 'WhatsApp', icon: <WolfIconWhatsapp size={23} /> },
    profile.email && { kind: 'email', label: 'Correo', icon: <IconMail size={22} color="#FFFFFF" /> },
  ].filter(Boolean) as { kind: string; label: string; icon: React.ReactNode }[]

  const socials = [
    profile.instagram && { kind: 'instagram', label: 'Instagram', icon: <IconInstagram size={16} color="#D1D5DB" /> },
    profile.facebook && { kind: 'facebook', label: 'Facebook', icon: <IconFacebook size={16} color="#D1D5DB" /> },
    profile.linkedin && { kind: 'linkedin', label: 'LinkedIn', icon: <IconLinkedin size={16} color="#D1D5DB" /> },
    profile.tiktok && { kind: 'tiktok', label: 'TikTok', icon: <IconTiktok size={16} color="#D1D5DB" /> },
    profile.youtube && { kind: 'youtube', label: 'YouTube', icon: <IconYoutube size={16} color="#D1D5DB" /> },
  ].filter(Boolean) as { kind: string; label: string; icon: React.ReactNode }[]

  const products = profile.links.filter((l) => l.type === 'product')
  const links = profile.links.filter((l) => l.type !== 'product')
  const [primary, ...rest] = links
  const hasLocation = !!(profile.address || profile.maps_url)
  const line = (fontSize: number, color: string, marginTop: number, extra: React.CSSProperties = {}): React.CSSProperties => ({
    margin: `${marginTop}px 0 0`,
    fontSize,
    lineHeight: 1.3,
    color,
    textAlign: 'center',
    ...extra,
  })

  const avatar = (
    <span style={{ position: 'relative', display: 'block', width: 96, height: 96 }}>
      {/* Aro exterior gris oscuro con filo claro, aro rojo fino y el lobo del logo sobre fondo radial */}
      <span
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          borderRadius: 9999,
          padding: 3,
          background: 'linear-gradient(180deg, #38383C 0%, #1D1A1C 55%, #161315 100%)',
          border: '1px solid rgba(255,255,255,0.16)',
          boxShadow: '0 10px 26px rgba(0,0,0,0.55)',
        }}
      >
        <span style={{ display: 'block', width: '100%', height: '100%', borderRadius: 9999, border: '2px solid #C7343E', padding: 1 }}>
          <span
            style={{
              display: 'block',
              width: '100%',
              height: '100%',
              borderRadius: 9999,
              overflow: 'hidden',
              background: 'radial-gradient(circle at 50% 40%, #2B2B2E 0%, #1A1A1C 55%, #0E0E10 100%)',
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={WOLF_IMAGE} alt="Lobo de Taller Wolf" width={82} height={82} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          </span>
        </span>
      </span>
      {profile.website && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            right: -1,
            bottom: -1,
            width: 30,
            height: 30,
            borderRadius: 9999,
            background: '#5A8BAE',
            border: '2px solid #0F0F13',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <IconGlobe size={18} color="#FFFFFF" />
        </span>
      )}
    </span>
  )

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        overflowY: 'auto',
        overscrollBehavior: 'none',
        WebkitOverflowScrolling: 'touch',
        backgroundColor: '#08080A',
        backgroundImage: `${NOISE}, ${GRAIN}`,
        fontFamily: FONT,
        color: '#FFFFFF',
        WebkitFontSmoothing: 'antialiased',
      }}
    >
      <PageBackground color="#08080A" />
      <div
        style={{
          maxWidth: 440,
          margin: '0 auto',
          minHeight: '100%',
          padding: '19.5px 17px 28px',
          borderRadius: '22px 22px 0 0',
          backgroundColor: '#0E0E13',
          backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.012), rgba(255,255,255,0)), ${NOISE}, ${GRAIN}`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {/* Avatar: el lobo abre la web del taller (si hay web) */}
        {profile.website ? (
          <a href={`/c/${slug}/website${srcParam}`} aria-label="Visitar la web de Taller Wolf" style={{ textDecoration: 'none' }}>
            {avatar}
          </a>
        ) : (
          avatar
        )}

        <h1 style={{ margin: '10.3px 0 0', fontSize: 35, fontWeight: 700, letterSpacing: '-0.015em', lineHeight: 1, textAlign: 'center' }}>{profile.display_name}</h1>
        {profile.website && <p style={line(13.5, '#C2C3CA', 3.2)}>Toca el lobo • Visita nuestra web</p>}
        {profile.job_title && <p style={line(13.6, '#D0D3D9', 5.5)}>{profile.job_title}</p>}
        {profile.address && <p style={line(12.2, '#C4C6CC', 4.6)}>{profile.address}</p>}
        {profile.bio && <p style={line(12.5, '#C2C3CA', 6.6)}>{profile.bio}</p>}

        {/* Contacto: contorno rojo de 1 px #E11D2E, fondo gris oscuro neutro, íconos blancos (WhatsApp con su logo) */}
        {contactButtons.length > 0 && (
          <div style={{ width: '100%', display: 'grid', gridTemplateColumns: `repeat(${contactButtons.length}, minmax(0, 1fr))`, gap: 20, marginTop: 11 }}>
            {contactButtons.map((btn) => (
              <a
                key={btn.kind}
                href={`/c/${slug}/${btn.kind}${srcParam}`}
                style={{
                  height: 46,
                  borderRadius: 10,
                  background: BUTTON_BG,
                  border: `1px solid ${RED}`,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  textDecoration: 'none',
                }}
              >
                {btn.icon}
                <span style={{ fontSize: 13.5, fontWeight: 500, lineHeight: 1.1, color: '#FFFFFF' }}>{btn.label}</span>
              </a>
            ))}
          </div>
        )}

        <a
          href={`/api/vcard/${slug}`}
          style={{
            marginTop: 10,
            width: '100%',
            height: 37,
            borderRadius: 10,
            background: 'transparent',
            border: `1px solid ${RED}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            textDecoration: 'none',
          }}
        >
          <WolfIconBookmark size={17} />
          <span style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF' }}>Guardar contacto</span>
        </a>
        <p style={line(11.3, '#BFBEC5', 3.4)}>Se guarda en tu teléfono en 1 toque</p>

        {links.length > 0 && (
          <div style={{ width: '100%', marginTop: 11.2 }}>
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.2, fontWeight: 500, letterSpacing: '0.01em', textTransform: 'uppercase', color: '#95838B' }}>Enlaces</p>

            {/* Primer enlace: llamada principal en rojo, con su subtítulo debajo */}
            {primary && (
              <>
                <a
                  href={`/l/${primary.id}${srcParam}`}
                  style={{
                    marginTop: 5.6,
                    width: '100%',
                    height: 49,
                    borderRadius: 12,
                    background: `linear-gradient(180deg, #BB2332, ${CTA_RED} 60%, #AE1F2D)`,
                    boxShadow: '0 6px 16px rgba(181,33,47,0.18), inset 0 1px 0 rgba(255,255,255,0.08)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    textDecoration: 'none',
                  }}
                >
                  {linkIcon(primary.icon, 23, WolfIconDocument)}
                  <span style={{ fontSize: 18.5, fontWeight: 700, color: '#FFFFFF', letterSpacing: '-0.01em' }}>{primary.title}</span>
                </a>
                {primary.subtitle && <p style={line(12, '#BDBFC3', 5.6)}>{primary.subtitle}</p>}
              </>
            )}

            {rest.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 15.5, marginTop: 26.5 }}>
                {rest.map((link) => (
                  <a
                    key={link.id}
                    href={`/l/${link.id}${srcParam}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      minHeight: 56.5,
                      padding: '9px 14px 9px 8px',
                      borderRadius: 13,
                      background: 'rgba(255,255,255,0.055)',
                      textDecoration: 'none',
                    }}
                  >
                    <span style={{ width: 38, height: 38, flexShrink: 0, borderRadius: 9, background: ICON_RED, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {linkIcon(link.icon, 22)}
                    </span>
                    <span style={{ flexGrow: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 17.5, fontWeight: 700, color: '#FFFFFF', lineHeight: 1.2 }}>{link.title}</span>
                      {link.subtitle && <span style={{ display: 'block', marginTop: 1, fontSize: 12.5, fontWeight: 600, color: '#FFFFFF', lineHeight: 1.25 }}>{link.subtitle}</span>}
                    </span>
                    <IconChevronRight size={20} color="#636266" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {products.length > 0 && (
          <div style={{ width: '100%', marginTop: 16, display: 'grid', gridTemplateColumns: products.length > 1 ? 'repeat(2, minmax(0, 1fr))' : '1fr', gap: 10 }}>
            {products.map((p) => (
              <a key={p.id} href={`/l/${p.id}${srcParam}`} style={{ display: 'flex', flexDirection: 'column', borderRadius: 13, overflow: 'hidden', background: 'rgba(255,255,255,0.055)', textDecoration: 'none' }}>
                {p.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image_url} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block' }} />
                )}
                <span style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '10px 12px 12px' }}>
                  {p.price_label && <span style={{ fontSize: 15, fontWeight: 800, color: '#FFFFFF' }}>{p.price_label}</span>}
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF' }}>{p.title}</span>
                  {p.subtitle && <span style={{ fontSize: 12, color: '#C4C6CC' }}>{p.subtitle}</span>}
                </span>
              </a>
            ))}
          </div>
        )}

        {socials.length > 0 && (
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            {socials.map((s) => (
              <a key={s.kind} href={`/c/${slug}/${s.kind}${srcParam}`} aria-label={s.label} style={{ width: 40, height: 40, borderRadius: 9999, background: BUTTON_BG, border: '1px solid rgba(255,255,255,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {s.icon}
              </a>
            ))}
          </div>
        )}

        {hasLocation && (
          <a
            href={`/c/${slug}/maps${srcParam}`}
            style={{
              width: '100%',
              marginTop: 8.7,
              height: 42,
              borderRadius: 11,
              border: '1.5px solid #7A7A80',
              background: 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              textDecoration: 'none',
            }}
          >
            <WolfIconPin size={21} />
            <span style={{ fontSize: 17, fontWeight: 700, color: '#FFFFFF' }}>Cómo llegar</span>
          </a>
        )}

        <p style={line(9.5, '#B4B5BC', 8.2)}>{WOLF_FOOTER}</p>
        <p style={line(11, '#B3B4BB', 13.5)}>
          Creado con Reymen • v{WOLF_TEMPLATE_VERSION} •{' '}
          <a href={`/feedback?slug=${slug}`} style={{ color: 'inherit', textDecoration: 'none' }}>
            Reportar problema
          </a>
        </p>
      </div>
    </div>
  )
}
