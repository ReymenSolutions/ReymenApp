"use client";

import { useEffect, useRef, useState } from "react";

/** Ancho real de teléfono al que se dibuja la tarjeta antes de reducirla. */
const CARD_WIDTH = 390;
/** Reducción inicial (cabe en ~280 px) hasta medir el espacio real al montarse. */
const FALLBACK_ZOOM = 0.72;

/**
 * Marco de teléfono de las réplicas de la tarjeta (estándar y Taller Wolf). La tarjeta se dibuja a
 * 390 px y se reduce con `zoom` al ancho que de verdad tenga su contenedor: la galería en 4
 * columnas, la columna de 300 px de «Editar perfil» o un celular. Así nunca se corta a la derecha.
 * `scrollbar-gutter: stable` evita que la barra de desplazamiento cambie el ancho al aparecer.
 */
export function SmartcardCardFrame({
  label,
  scrollerStyle,
  cardStyle,
  caption,
  children,
}: {
  label: string;
  scrollerStyle?: React.CSSProperties;
  cardStyle?: React.CSSProperties;
  caption?: React.ReactNode;
  children: React.ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(FALLBACK_ZOOM);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      const width = el.clientWidth;
      if (width > 0) setZoom(Math.min(1, width / CARD_WIDTH));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <figure aria-label={label} className="mx-auto w-full max-w-[312px]">
      <div className="overflow-hidden rounded-[28px] border-[6px] border-slate-800 shadow-lg">
        <div ref={scrollerRef} className="max-h-[600px] overflow-y-auto overflow-x-hidden" style={{ scrollbarGutter: "stable", ...scrollerStyle }}>
          <div data-card-zoom={zoom} style={{ ...cardStyle, width: CARD_WIDTH, zoom }}>
            {children}
          </div>
        </div>
      </div>
      {caption}
    </figure>
  );
}
