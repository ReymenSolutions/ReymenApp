"use client";

import { useState } from "react";
import { ShoppingBag } from "lucide-react";

/**
 * Miniatura de las listas (ronda 9). Sin carga diferida (en el iPhone, dentro de un área con scroll, a veces
 * nunca cargaba y quedaba el recuadro vacío). Si la miniatura falla, prueba la foto completa; si también falla,
 * muestra el ícono en vez de un recuadro en blanco.
 */
export function ThumbImage({ photoId, alt }: { photoId: string; alt: string }) {
  const [stage, setStage] = useState<"thumb" | "full" | "icon">("thumb");
  if (stage === "icon") return <ShoppingBag className="h-1/2 w-1/2 text-blue-800/60" aria-hidden />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- foto privada servida por la API con sesión
    <img
      src={stage === "thumb" ? `/api/resale/photos/${photoId}?size=thumb` : `/api/resale/photos/${photoId}`}
      alt={alt}
      className="h-full w-full object-cover"
      decoding="async"
      onError={() => setStage(stage === "thumb" ? "full" : "icon")}
    />
  );
}
