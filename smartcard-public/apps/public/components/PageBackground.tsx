/**
 * Pinta el fondo de toda la página (html y body) con el color de la tarjeta y deja la página quieta:
 * html y body no se desplazan (overflow hidden), la tarjeta se desplaza dentro de su propio
 * contenedor fijo (ProfileView / WolfProfileView) con `overscroll-behavior: none`. Así no hay rebote
 * ni arriba ni abajo en iOS 16+; en iOS más viejo puede rebotar, pero del color de la tarjeta.
 * `:root body` gana a la clase `.bg-white` sin usar !important. El color solo se acepta si es un
 * hex o un color-mix armado por la propia tarjeta (sin < > { } ;), para no inyectar CSS.
 */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|color-mix\(in srgb, #[0-9a-fA-F]{3,8} \d{1,3}%, #[0-9a-fA-F]{3,8}\))$/

export function PageBackground({ color }: { color: string }) {
  if (!SAFE_COLOR.test(color)) return null
  return <style>{`html{background-color:${color};overscroll-behavior:none;overflow:hidden;height:100%}:root body{background-color:${color};overscroll-behavior:none;overflow:hidden;height:100%}`}</style>
}
