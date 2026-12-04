import type { PublicProfile } from '@reymen/database'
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
  IconCalendar,
  IconDocument,
} from './icons'

/**
 * Plantilla personalizada de Taller Wolf (dic 2026) — theme con layout 'wolf'. Mismos datos y mismas
 * rutas de clic que ProfileView (/c/{slug}/{kind}, /l/{id}, /api/vcard/{slug}, /feedback); solo
 * cambia la presentación. Mapeo de campos del perfil:
 *   display_name → nombre · job_title → línea de servicios · address → dirección · bio → horario
 *   website → «Toca el lobo · Visita nuestra web» (el avatar abre la web)
 *   primer enlace → botón rojo grande (su subtitle va debajo) · demás enlaces → filas con subtítulo
 * Las demás plantillas no usan este componente.
 */
const RED = '#E11D2E'
const BUTTON_BG = '#1F2937'
const WOLF_FOOTER = 'Garantía 90 días / 5,000 km · Factura bajo demanda'

const ICONS: Record<string, (props: { size?: number; color?: string }) => React.ReactNode> = {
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

function linkIcon(icon: string | null, size: number, color: string, fallback = IconGlobe) {
  const Component = (icon && ICONS[icon]) || fallback
  return <Component size={size} color={color} />
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function WolfProfileView({ profile, slug, srcParam }: { profile: PublicProfile; slug: string; srcParam: string }) {
  const contactButtons = [
    profile.phone && { kind: 'call', label: 'Llamar', icon: <IconPhone size={20} color="#FFFFFF" /> },
    profile.whatsapp && { kind: 'whatsapp', label: 'WhatsApp', icon: <IconWhatsapp size={20} color="#25D366" /> },
    profile.email && { kind: 'email', label: 'Correo', icon: <IconMail size={20} color="#FFFFFF" /> },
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
  const lineStyle: React.CSSProperties = { margin: '6px 0 0', fontSize: 14.5, lineHeight: 1.45, color: '#D1D5DB', textAlign: 'center' }

  const avatar = (
    <span style={{ position: 'relative', display: 'block', width: 120, height: 120 }}>
      <span
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          borderRadius: 9999,
          padding: 3,
          background: '#0B0B0C',
          border: `2.5px solid ${RED}`,
          boxShadow: `0 0 0 4px rgba(255,255,255,0.05), 0 12px 30px rgba(0,0,0,0.6)`,
        }}
      >
        {profile.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.photo_url} alt={profile.display_name} style={{ width: '100%', height: '100%', borderRadius: 9999, objectFit: 'cover', display: 'block' }} />
        ) : (
          <span style={{ width: '100%', height: '100%', borderRadius: 9999, background: '#111114', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 36, fontWeight: 800, color: '#FFFFFF' }}>
            {initials(profile.display_name)}
          </span>
        )}
      </span>
      {profile.website && (
        <span
          aria-hidden="true"
          style={{ position: 'absolute', right: -2, bottom: 6, width: 34, height: 34, borderRadius: 9999, background: '#3F5F86', border: '3px solid #141416', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <IconGlobe size={17} color="#FFFFFF" />
        </span>
      )}
    </span>
  )

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        minHeight: '100dvh',
        background:
          'radial-gradient(ellipse at 20% 10%, rgba(255,255,255,0.035), transparent 45%), radial-gradient(ellipse at 85% 70%, rgba(255,255,255,0.025), transparent 40%), #0B0B0C',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif',
        color: '#FFFFFF',
      }}
    >
      <div
        style={{
          maxWidth: 440,
          margin: '0 auto',
          minHeight: '100dvh',
          padding: '22px 18px 30px',
          background: 'linear-gradient(180deg, rgba(31,31,35,0.92), rgba(18,18,20,0.96))',
          borderLeft: '1px solid rgba(255,255,255,0.04)',
          borderRight: '1px solid rgba(255,255,255,0.04)',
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

        <h1 style={{ margin: '14px 0 0', fontSize: 32, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.1, textAlign: 'center' }}>{profile.display_name}</h1>
        {profile.website && <p style={{ ...lineStyle, marginTop: 8, color: '#C9CDD3' }}>Toca el lobo · Visita nuestra web</p>}
        {profile.job_title && <p style={{ ...lineStyle, marginTop: 10 }}>{profile.job_title}</p>}
        {profile.address && <p style={{ ...lineStyle, fontSize: 12.5, letterSpacing: '-0.01em' }}>{profile.address}</p>}
        {profile.bio && <p style={{ ...lineStyle, fontSize: 13.5 }}>{profile.bio}</p>}

        {/* Contacto: rectángulos con contorno rojo de 1 px, fondo #1F2937 */}
        {contactButtons.length > 0 && (
          <div style={{ width: '100%', display: 'grid', gridTemplateColumns: `repeat(${contactButtons.length}, minmax(0, 1fr))`, gap: 10, marginTop: 18 }}>
            {contactButtons.map((btn) => (
              <a
                key={btn.kind}
                href={`/c/${slug}/${btn.kind}${srcParam}`}
                style={{
                  height: 58,
                  borderRadius: 12,
                  background: BUTTON_BG,
                  border: `1px solid ${RED}`,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  textDecoration: 'none',
                }}
              >
                {btn.icon}
                <span style={{ fontSize: 13.5, fontWeight: 600, color: '#FFFFFF' }}>{btn.label}</span>
              </a>
            ))}
          </div>
        )}

        <a
          href={`/api/vcard/${slug}`}
          style={{
            marginTop: 12,
            width: '100%',
            height: 48,
            borderRadius: 12,
            background: 'rgba(0,0,0,0.25)',
            border: `1px solid ${RED}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            textDecoration: 'none',
          }}
        >
          <IconContactCard size={18} color="#FFFFFF" />
          <span style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF' }}>Guardar contacto</span>
        </a>
        <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#D1D5DB' }}>Se guarda en tu teléfono en 1 toque</p>

        {links.length > 0 && (
          <div style={{ width: '100%', marginTop: 20 }}>
            <p style={{ margin: '0 0 10px 2px', fontSize: 13, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#E28A92' }}>Enlaces</p>

            {/* Primer enlace: llamada principal en rojo, con su subtítulo debajo */}
            {primary && (
              <>
                <a
                  href={`/l/${primary.id}${srcParam}`}
                  style={{
                    width: '100%',
                    height: 58,
                    borderRadius: 14,
                    background: `linear-gradient(180deg, #E8283A, ${RED} 55%, #C81827)`,
                    boxShadow: '0 10px 24px rgba(225,29,46,0.28), inset 0 1px 0 rgba(255,255,255,0.18)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    textDecoration: 'none',
                  }}
                >
                  {linkIcon(primary.icon, 22, '#FFFFFF', IconDocument)}
                  <span style={{ fontSize: 20, fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.01em' }}>{primary.title}</span>
                </a>
                {primary.subtitle && <p style={{ margin: '8px 0 0', fontSize: 13, color: '#D1D5DB', textAlign: 'center' }}>{primary.subtitle}</p>}
              </>
            )}

            {rest.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 18 }}>
                {rest.map((link) => (
                  <a
                    key={link.id}
                    href={`/l/${link.id}${srcParam}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '11px 12px',
                      borderRadius: 16,
                      background: 'rgba(255,255,255,0.05)',
                      border: '1px solid rgba(255,255,255,0.05)',
                      textDecoration: 'none',
                    }}
                  >
                    <span style={{ width: 42, height: 42, flexShrink: 0, borderRadius: 11, background: RED, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {linkIcon(link.icon, 20, '#FFFFFF')}
                    </span>
                    <span style={{ flexGrow: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 17, fontWeight: 700, color: '#FFFFFF', lineHeight: 1.25 }}>{link.title}</span>
                      {link.subtitle && <span style={{ display: 'block', marginTop: 2, fontSize: 13, fontWeight: 600, color: '#E5E7EB' }}>{link.subtitle}</span>}
                    </span>
                    <IconChevronRight size={18} color="#9CA3AF" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {products.length > 0 && (
          <div style={{ width: '100%', marginTop: 18, display: 'grid', gridTemplateColumns: products.length > 1 ? 'repeat(2, minmax(0, 1fr))' : '1fr', gap: 10 }}>
            {products.map((p) => (
              <a key={p.id} href={`/l/${p.id}${srcParam}`} style={{ display: 'flex', flexDirection: 'column', borderRadius: 14, overflow: 'hidden', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.06)', textDecoration: 'none' }}>
                {p.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image_url} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block' }} />
                )}
                <span style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '10px 12px 12px' }}>
                  {p.price_label && <span style={{ fontSize: 15, fontWeight: 800, color: '#FFFFFF' }}>{p.price_label}</span>}
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF' }}>{p.title}</span>
                  {p.subtitle && <span style={{ fontSize: 12, color: '#D1D5DB' }}>{p.subtitle}</span>}
                </span>
              </a>
            ))}
          </div>
        )}

        {socials.length > 0 && (
          <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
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
              marginTop: 14,
              height: 52,
              borderRadius: 14,
              border: '1px solid rgba(255,255,255,0.38)',
              background: 'rgba(0,0,0,0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              textDecoration: 'none',
            }}
          >
            <IconMapPin size={20} color={RED} />
            <span style={{ fontSize: 19, fontWeight: 800, color: '#FFFFFF' }}>Cómo llegar</span>
          </a>
        )}

        <p style={{ margin: '14px 0 0', fontSize: 11.5, color: '#C9CDD3', textAlign: 'center' }}>{WOLF_FOOTER}</p>
        <p style={{ margin: '14px 0 0', fontSize: 12, color: '#B8BCC3', textAlign: 'center' }}>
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
