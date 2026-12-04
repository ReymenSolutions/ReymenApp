/**
 * Pinta el fondo de toda la página (html y body) con el color de la tarjeta y quita el rebote al
 * deslizar más allá del inicio o del final (`overscroll-behavior: none`, iOS 16+). Sin esto, ese
 * rebote dejaba ver el body blanco del layout (bg-white). En iOS más viejo el rebote sigue, pero ya
 * del color de la tarjeta. El contenido que no cabe en pantalla se sigue desplazando normal.
 * `:root body` gana a la clase `.bg-white` sin usar !important. El color solo se acepta si es un
 * hex o un color-mix armado por la propia tarjeta (sin < > { } ;), para no inyectar CSS.
 */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|color-mix\(in srgb, #[0-9a-fA-F]{3,8} \d{1,3}%, #[0-9a-fA-F]{3,8}\))$/

export function PageBackground({ color }: { color: string }) {
  if (!SAFE_COLOR.test(color)) return null
  return <style>{`html{background-color:${color};overscroll-behavior:none}:root body{background-color:${color};overscroll-behavior:none}`}</style>
}
