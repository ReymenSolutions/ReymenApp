import type { PublicProfile } from '@reymen/database'
import { mergeThemeConfig, contrastRatio } from '@reymen/lib'
import {
  IconPhone,
  IconWhatsapp,
  IconMail,
  IconGlobe,
  IconMapPin,
  IconChevronRight,
  IconContactCard,
  IconInstagram,
  IconFacebook,
  IconLinkedin,
  IconTiktok,
  IconYoutube,
  IconStar,
  IconCart,
  IconMercadoLibre,
  IconCheck,
  IconReymen,
  IconCalendar,
  IconDocument,
} from './icons'
import { WolfProfileView } from './WolfProfileView'
import { PageBackground } from './PageBackground'

// Fase 17.1: `link.icon` (profile_links.icon, whitelist en
// supabase/migrations/20260912120003_profile_link_icon_whitelist.sql y en
// packages/lib/src/link-icons.ts) elige qué ícono pintar en la lista de
// "Enlaces" -- antes siempre era IconGlobe sin importar el link. Un valor
// nulo, vacío o que no calce con ninguna clave (link viejo de antes de esta
// fase, o dato corrupto) cae al genérico -- nunca debe tumbar el render.
const LINK_ICON_COMPONENTS: Record<string, (props: { size?: number; color?: string }) => React.ReactNode> = {
  instagram: IconInstagram,
  facebook: IconFacebook,
  tiktok: IconTiktok,
  youtube: IconYoutube,
  linkedin: IconLinkedin,
  whatsapp: IconWhatsapp,
  reviews: IconStar,
  phone: IconPhone,
  email: IconMail,
  maps: IconMapPin,
  mercadolibre: IconMercadoLibre,
  shopping: IconCart,
  calendar: IconCalendar,
  document: IconDocument,
}

function resolveLinkIcon(icon: string | null, size: number, color: string) {
  const Component = (icon && LINK_ICON_COMPONENTS[icon]) || IconGlobe
  return <Component size={size} color={color} />
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/**
 * Landing público de un perfil digital (Fase 11) -- la misma pieza se
 * renderiza sin importar si se llegó por /{slug}, /n/{code} o /q/{code}
 * (ARCHITECTURE.md sección 98: "rewrite, no redirect", para no perder un
 * round-trip ni duplicar contenido a ojos de buscadores). El diseño sigue
 * de cerca el bosquejo aprobado antes de esta fase (mismo hero con formas
 * decorativas, avatar circular superpuesto, botones de contacto redondos,
 * CTA de guardar contacto, lista de links tipo linktree, iconos sociales y
 * tarjeta de ubicación) -- aquí con datos reales en vez de los de ejemplo.
 *
 * Todos los botones de contacto/social y cada link de la lista pasan por
 * una ruta propia (`/c/{slug}/{kind}`, `/l/{linkId}`) en vez de un href
 * directo -- son las que registran el clic en `events` del lado servidor y
 * luego redirigen, así que no hace falta JavaScript de cliente para nada de
 * esto (ver FASE11.md sección 3).
 */
export function ProfileView({
  profile,
  slug,
  source = 'DIRECT',
}: {
  profile: PublicProfile
  slug: string
  source?: 'NFC' | 'QR' | 'DIRECT'
}) {
  // Se re-manda como query string a las rutas de clic (/c, /l) para que un
  // clic hecho dentro de una sesión que llegó por NFC/QR se cuente con ese
  // mismo origen en `events`, en vez de caer siempre a DIRECT solo porque
  // el clic en sí es una petición nueva y sin sesión.
  const srcParam = source === 'DIRECT' ? '' : `?src=${source}`
  const tokens = mergeThemeConfig(profile.theme.config, profile.theme.overrides)
  // Plantilla personalizada de Taller Wolf: solo para themes con layout 'wolf'.
  if (tokens.layout === 'wolf') return <WolfProfileView profile={profile} slug={slug} srcParam={srcParam} />

  // Rediseño premium (dic 2026): fondo plano, UN solo color de acento por variante y todo lo demás
  // neutro (texto negro/blanco y gris #6B7280). La estructura, los datos y las rutas de clic no cambian.
  const accent = tokens.accent_color
  // Fondo: el propio de la tarjeta (background_color) o el de la variante base.
  // Si el acento no es el de fábrica de la variante, el fondo claro se tiñe del acento para que
  // nunca quede, por ejemplo, un acento rojo sobre el azul de «Corporate».
  const VARIANT_BG: Record<string, { bg: string; accent: string }> = {
    minimal: { bg: '#F5F2ED', accent: '#6C5CE7' },
    corporate: { bg: '#DBEAFE', accent: '#2563EB' },
    real_estate: { bg: '#F5E6D3', accent: '#B45309' },
  }
  const variant = VARIANT_BG[tokens.layout] ?? VARIANT_BG.minimal
  const customBg = tokens.background_color
  const isDark = customBg
    ? (contrastRatio(customBg, '#FFFFFF') ?? 0) > (contrastRatio(customBg, '#000000') ?? 0)
    : tokens.dark_background
  const pageBg =
    customBg ??
    (isDark
      ? '#1A1A1A'
      : tokens.layout === 'minimal' || accent.toUpperCase() === variant.accent
        ? variant.bg
        : `color-mix(in srgb, ${accent} 14%, #FFFFFF)`)
  const textPrimary = isDark ? '#FFFFFF' : '#111111'
  // Gris secundario: #6B7280 queda por debajo de 4.5:1 sobre los fondos claros de color; un tono más oscuro sí llega.
  const textMuted = isDark ? '#9CA3AF' : '#5B6270'
  const textLabel = isDark ? '#D1D5DB' : '#374151'
  const hairline = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(17,17,17,0.08)'
  const surface = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.55)'
  const chevron = isDark ? '#6B7280' : '#C4C7CC'
  // Texto sobre el acento (botón principal, avatar): blanco o casi negro, el que contraste más.
  const onAccent =
    (contrastRatio(accent, '#FFFFFF') ?? 0) >= (contrastRatio(accent, '#111111') ?? 0) ? '#FFFFFF' : '#111111'
  // Acento como texto (puesto): si sobre el fondo no llega a 4.5:1, se oscurece/aclara un poco.
  const accentText =
    customBg || (contrastRatio(accent, isDark ? '#1A1A1A' : variant.bg) ?? 0) >= 4.5
      ? accent
      : `color-mix(in srgb, ${accent} 82%, ${isDark ? '#FFFFFF' : '#000000'})`
  const shadowSoft = isDark ? '0 1px 2px rgba(0,0,0,0.4)' : '0 1px 2px rgba(17,17,17,0.04)'
  const avatarSize = 112

  const iconCircle = (child: React.ReactNode, size = 40) => (
    <span
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: 9999,
        border: `1px solid color-mix(in srgb, ${accent} 45%, transparent)`,
        background: `color-mix(in srgb, ${accent} 8%, transparent)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {child}
    </span>
  )

  const contactButtons = [
    profile.phone && { kind: 'call', label: 'Llamar', icon: <IconPhone size={20} color={accent} /> },
    profile.whatsapp && { kind: 'whatsapp', label: 'WhatsApp', icon: <IconWhatsapp size={20} color={accent} /> },
    profile.email && { kind: 'email', label: 'Correo', icon: <IconMail size={20} color={accent} /> },
  ].filter(Boolean) as { kind: string; label: string; icon: React.ReactNode }[]

  const socials = [
    profile.instagram && { kind: 'instagram', label: 'Instagram', icon: <IconInstagram size={16} color={textMuted} /> },
    profile.facebook && { kind: 'facebook', label: 'Facebook', icon: <IconFacebook size={16} color={textMuted} /> },
    profile.linkedin && { kind: 'linkedin', label: 'LinkedIn', icon: <IconLinkedin size={16} color={textMuted} /> },
    profile.tiktok && { kind: 'tiktok', label: 'TikTok', icon: <IconTiktok size={16} color={textMuted} /> },
    profile.youtube && { kind: 'youtube', label: 'YouTube', icon: <IconYoutube size={16} color={textMuted} /> },
  ].filter(Boolean) as { kind: string; label: string; icon: React.ReactNode }[]

  const hasLocation = !!(profile.address || profile.maps_url)
  // Productos (type = 'product') van en su propia sección, como tarjetas con
  // foto y precio; el resto sigue en "Enlaces". Los dos pasan por /l/{id}.
  const products = profile.links.filter((l) => l.type === 'product')
  const links = profile.links.filter((l) => l.type !== 'product')

  const sectionTitle = (text: string) => (
    <p
      style={{
        margin: '0 0 12px 2px',
        fontSize: 12,
        fontWeight: 600,
        letterSpacing: '0.14em',
        textTransform: 'uppercase',
        color: textLabel,
      }}
    >
      {text}
    </p>
  )

  const rowStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    padding: '14px 16px',
    background: surface,
    border: `1px solid ${hairline}`,
    borderRadius: 16,
    boxShadow: shadowSoft,
    textDecoration: 'none',
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        overflowY: 'auto',
        overscrollBehavior: 'none',
        WebkitOverflowScrolling: 'touch',
        background: pageBg,
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif',
      }}
    >
      <PageBackground color={pageBg} />
      <div
        style={{
          position: 'relative',
          maxWidth: 440,
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          padding: '18px 22px 36px',
        }}
      >
        {/* Encabezado: marca REYMEN discreta a la izquierda; el logo del negocio, si lo hay, a la derecha. */}
        <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: accentText, fontSize: 11, fontWeight: 700, letterSpacing: '0.12em' }}>
            <IconReymen size={13} color={accentText} />
            REYMEN
          </span>
          {profile.logo_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.logo_url} alt="" style={{ height: 24, maxWidth: 110, objectFit: 'contain' }} />
          )}
        </div>

        {/* Avatar: color sólido del acento, anillo fino del mismo color y verificación abajo a la derecha. */}
        <div
          style={{
            position: 'relative',
            marginTop: 18,
            width: avatarSize,
            height: avatarSize,
            borderRadius: 9999,
            padding: 4,
            border: `2px solid ${accent}`,
            boxShadow: isDark ? '0 10px 28px rgba(0,0,0,0.45)' : '0 10px 28px rgba(17,17,17,0.10)',
            flexShrink: 0,
          }}
        >
          {profile.photo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.photo_url}
              alt={profile.display_name}
              style={{ width: '100%', height: '100%', borderRadius: 9999, objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                borderRadius: 9999,
                background: accent,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <span style={{ fontFamily: 'Georgia, "Times New Roman", serif', fontSize: 40, fontWeight: 500, color: onAccent, letterSpacing: '-0.01em' }}>
                {initials(profile.display_name)}
              </span>
            </div>
          )}
          <span
            title="Perfil verificado por REYMEN"
            style={{
              position: 'absolute',
              right: 4,
              bottom: 8,
              width: 24,
              height: 24,
              borderRadius: 9999,
              background: accent,
              border: `2px solid ${pageBg}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <IconCheck size={12} color={onAccent} />
          </span>
        </div>

        {/* Identidad */}
        <div style={{ marginTop: 20, textAlign: 'center' }}>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, color: textPrimary, letterSpacing: '-0.02em', lineHeight: 1.15 }}>
            {profile.display_name}
          </h1>
          {profile.job_title && (
            <p style={{ margin: '10px 0 0', fontSize: 13, fontWeight: 600, letterSpacing: '0.14em', textTransform: 'uppercase', color: accentText }}>
              {profile.job_title}
            </p>
          )}
          {profile.company && (
            <p style={{ margin: '6px 0 0', fontSize: 14, color: textMuted, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {profile.company}
              <span
                aria-hidden="true"
                style={{ width: 14, height: 14, borderRadius: 9999, background: `color-mix(in srgb, ${accent} 16%, transparent)`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <IconCheck size={9} color={accent} />
              </span>
            </p>
          )}
        </div>

        {profile.bio && (
          <p style={{ margin: '22px 0 0', fontSize: 15, lineHeight: 1.6, fontWeight: 400, color: textMuted, textAlign: 'center', maxWidth: 320 }}>
            {profile.bio}
          </p>
        )}

        {/* Contacto */}
        {contactButtons.length > 0 && (
          <div style={{ display: 'flex', gap: 22, marginTop: 28 }}>
            {contactButtons.map((btn) => (
              <a
                key={btn.kind}
                href={`/c/${slug}/${btn.kind}${srcParam}`}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, width: 64, textDecoration: 'none' }}
              >
                <span
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 9999,
                    background: surface,
                    border: `1px solid ${hairline}`,
                    boxShadow: shadowSoft,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {btn.icon}
                </span>
                <span style={{ fontSize: 12, fontWeight: 600, color: textLabel }}>{btn.label}</span>
              </a>
            ))}
          </div>
        )}

        {/* Guardar contacto */}
        <a
          href={`/api/vcard/${slug}`}
          style={{
            marginTop: 22,
            width: '100%',
            height: 54,
            borderRadius: 9999,
            background: accent,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            textDecoration: 'none',
            boxShadow: `0 8px 20px color-mix(in srgb, ${accent} 30%, transparent)`,
          }}
        >
          <IconContactCard size={18} color={onAccent} />
          <span style={{ fontSize: 16, fontWeight: 700, color: onAccent, letterSpacing: '-0.005em' }}>Guardar contacto</span>
        </a>
        <p style={{ margin: '8px 0 0', fontSize: 12, color: textMuted }}>Se guarda en tu teléfono en 1 toque</p>

        {/* Links */}
        {links.length > 0 && (
          <div style={{ width: '100%', marginTop: 30 }}>
            {sectionTitle('Enlaces')}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {links.map((link) => (
                <a key={link.id} href={`/l/${link.id}${srcParam}`} style={rowStyle}>
                  {iconCircle(resolveLinkIcon(link.icon, 18, accent))}
                  <span style={{ flexGrow: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: textPrimary, lineHeight: 1.3 }}>{link.title}</span>
                    {link.subtitle ? (
                      <span style={{ display: 'block', marginTop: 2, fontSize: 13, color: textMuted, lineHeight: 1.35 }}>{link.subtitle}</span>
                    ) : link.icon === 'reviews' ? (
                      // Decorativo: invita a calificar; no representa una calificación real.
                      <span aria-hidden="true" style={{ display: 'flex', gap: 2, marginTop: 4 }}>
                        {[0, 1, 2, 3, 4].map((n) => (
                          <IconStar key={n} size={11} color="#D4A017" />
                        ))}
                      </span>
                    ) : null}
                  </span>
                  <IconChevronRight size={16} color={chevron} />
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Productos */}
        {products.length > 0 && (
          <div style={{ width: '100%', marginTop: 30 }}>
            {sectionTitle('Productos')}
            <div style={{ display: 'grid', gridTemplateColumns: products.length > 1 ? 'repeat(2, minmax(0, 1fr))' : '1fr', gap: 10 }}>
              {products.map((p) => (
                <a
                  key={p.id}
                  href={`/l/${p.id}${srcParam}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    background: surface,
                    border: `1px solid ${hairline}`,
                    borderRadius: 16,
                    boxShadow: shadowSoft,
                    overflow: 'hidden',
                    textDecoration: 'none',
                  }}
                >
                  {p.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.image_url}
                      alt=""
                      loading="lazy"
                      style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block', background: hairline }}
                    />
                  ) : (
                    <span
                      style={{
                        width: '100%',
                        aspectRatio: '4 / 3',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: `color-mix(in srgb, ${accent} 8%, transparent)`,
                      }}
                    >
                      <IconGlobe size={22} color={accent} />
                    </span>
                  )}
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '10px 12px 12px' }}>
                    {p.price_label && <span style={{ fontSize: 15, fontWeight: 700, color: textPrimary }}>{p.price_label}</span>}
                    <span style={{ fontSize: 13, fontWeight: 600, color: textPrimary, lineHeight: 1.3 }}>{p.title}</span>
                    {p.subtitle && <span style={{ fontSize: 12, color: textMuted, lineHeight: 1.3 }}>{p.subtitle}</span>}
                    <span style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: accentText, display: 'flex', alignItems: 'center', gap: 4 }}>
                      Ver detalles <IconChevronRight size={12} color={accentText} />
                    </span>
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Redes sociales: pequeñas y en gris para no competir con los enlaces. */}
        {socials.length > 0 && (
          <div style={{ display: 'flex', gap: 12, marginTop: 28 }}>
            {socials.map((s) => (
              <a
                key={s.kind}
                href={`/c/${slug}/${s.kind}${srcParam}`}
                aria-label={s.label}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 9999,
                  background: surface,
                  border: `1px solid ${hairline}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textDecoration: 'none',
                }}
              >
                {s.icon}
              </a>
            ))}
          </div>
        )}

        {/* Ubicación */}
        {hasLocation && (
          <a href={`/c/${slug}/maps${srcParam}`} style={{ ...rowStyle, width: '100%', marginTop: 24 }}>
            {iconCircle(<IconMapPin size={18} color={accent} />)}
            <span style={{ flexGrow: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: textPrimary }}>
                {profile.address ?? 'Ver ubicación'}
              </span>
              <span style={{ display: 'block', fontSize: 13, color: textMuted, marginTop: 2 }}>Abre en Maps</span>
            </span>
            <IconChevronRight size={16} color={chevron} />
          </a>
        )}

        {/* Footer: discreto. «Reportar problema» lleva el slug para saber de qué tarjeta vino (Fase 17). */}
        <p style={{ margin: '40px 0 0', fontSize: 11, color: textMuted, textAlign: 'center' }}>
          Creado con Reymen
          {process.env.NEXT_PUBLIC_APP_VERSION ? ` · v${process.env.NEXT_PUBLIC_APP_VERSION}` : ''}
          {' · '}
          <a href={`/feedback?slug=${slug}`} style={{ color: 'inherit', textDecoration: 'underline' }}>
            Reportar problema
          </a>
        </p>
      </div>
    </div>
  )
}
