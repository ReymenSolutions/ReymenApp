"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * Ronda 13: «nunca un aviso de éxito con la pantalla vieja». Devuelve `refreshNow()`, que pide al servidor la
 * pantalla actualizada y se resuelve cuando React ya la pintó (fin de la transición). Así el orden es:
 * acción → pantalla nueva → aviso. Si el componente se desmonta porque la pantalla nueva lo reemplazó (p. ej. una
 * sección con `key`), también se resuelve: eso ya es la pantalla nueva. Tope de 8 s por si la red se cae.
 */
export function useFreshRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const waiters = useRef<(() => void)[]>([]);
  useEffect(() => {
    if (!pending && waiters.current.length) waiters.current.splice(0).forEach((f) => f());
  }, [pending]);
  useEffect(() => () => { waiters.current.splice(0).forEach((f) => f()); }, []);
  return useCallback(
    () =>
      new Promise<void>((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        waiters.current.push(finish);
        setTimeout(finish, 8_000);
        startTransition(() => { router.refresh(); });
      }),
    [router],
  );
}
