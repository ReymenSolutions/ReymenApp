import { isBillingSuspended, billingRecoveryPath } from "@/lib/billing-access";
import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth.config";
import { IMPERSONATION_COOKIE, decodeImpersonationCookie } from "@/lib/impersonation-cookie";

// Next 16 proxy runs on Node. Keep lightweight JWT authentication; billing access
// is revalidated in the database so payment or suspension takes effect immediately.
const { auth } = NextAuth(authConfig);

export default auth(async (req) => {
  const { pathname } = req.nextUrl;
  const session = req.auth;

  const isAuthPage =
    pathname.startsWith("/login") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/reset-password");
  const isAdminRoute = pathname.startsWith("/admin");
  const isPortalRoute = pathname.startsWith("/portal");
  const isWebhookRoute = pathname.startsWith("/api/webhooks");
  const isApiV1Route = pathname.startsWith("/api/v1");
  const isAuthApiRoute = pathname.startsWith("/api/auth");
  const isCronRoute = pathname.startsWith("/api/cron");
  const isHealthRoute = pathname.startsWith("/api/health");
  // Formulario público de opinión (el cliente entra desde un enlace con token único, sin cuenta).
  const isPublicLoyaltyRoute = pathname === "/lealtad" || pathname.startsWith("/lealtad/");
  const isFeedbackRoute = pathname.startsWith("/feedback/");
  // API pública del sitio (reymen.mx): leads, chat y planes; se protegen solas (origen, límites, campo trampa).
  const isPublicApiRoute = pathname.startsWith("/api/public");
  // Private pilot visitor: the page checks staging flags and the API validates
  // its expiring bearer capability. Operators still require portal sessions.
  const isPrivateChatVisitor = pathname === "/mark-chat" || pathname === "/api/mark-chat";
  // Realty: landing pública de una propiedad (/p/<slug>), sus eventos y sus fotos publicadas
  // (la ruta de fotos revisa sola si la propiedad es pública o si la sesión es de la organización).
  const isPublicRealtyRoute = pathname.startsWith("/p/") || pathname.startsWith("/api/realty/public/") || pathname.startsWith("/api/realty/media/");
  // Taller Wolf: la página y el POST comprueban módulo, organización explícita y logotipo limpio.
  const isPublicWorkshopRoute = pathname === "/taller-wolf" || pathname.startsWith("/api/workshop/public/");
  // Invoice capabilities are verified in the exact file handler. No other fiscal route is public.
  const isFiscalFileCapability = req.method === "GET" &&
    /^\/api\/workshop\/invoices\/[^/]+\/(pdf|xml)$/.test(pathname) &&
    Boolean(req.nextUrl.searchParams.get("token"));
  // Retail: web pública de ventas (/tienda/<slug>); la página sola revisa que el negocio tenga el módulo RETAIL.
  const isPublicRetailRoute = pathname === "/tienda" || pathname.startsWith("/tienda/");
  // Wallet: Apple llama al servicio web del pase (se autentica con el token del pase) y Google descarga el logo del programa.
  const isWalletRoute = pathname.startsWith("/api/wallet/");
  // Reventa: feed de catálogo para Meta; se autentica con la llave secreta en la ruta (sin llave válida → 404).
  const isResaleFeedRoute = pathname.startsWith("/api/resale/feed/");

  // Public routes — webhook and cron routes authenticate themselves
  // (HMAC signature / CRON_SECRET) rather than via session, /api/v1/* routes
  // authenticate via X-Api-Key matched against the org's own n8nWebhookSecret
  // (falling back to session only for browser callers, checked inside each
  // route) so n8n's pull requests must not be redirected to /login here, and
  // the health check must be reachable by load balancers/uptime monitors
  // without a session
  if (isAuthPage || isWebhookRoute || isApiV1Route || isAuthApiRoute || isCronRoute || isHealthRoute || isFeedbackRoute || isPublicLoyaltyRoute || isPublicRealtyRoute || isPublicWorkshopRoute || isPublicRetailRoute || isPublicApiRoute || isPrivateChatVisitor || isWalletRoute || isResaleFeedRoute || isFiscalFileCapability) {
    return NextResponse.next();
  }

  // No session → redirect to login
  if (!session) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (isPortalRoute && session.user.organizationId && !billingRecoveryPath(pathname) && await isBillingSuspended(session.user.organizationId)) {
    return NextResponse.redirect(new URL("/portal/settings?billing=overdue#facturacion", req.url));
  }
  const role = session.user.role;

  // Admin routes require SUPER_ADMIN or ADMIN
  if (isAdminRoute && role !== "SUPER_ADMIN" && role !== "ADMIN") {
    return NextResponse.redirect(new URL("/portal/dashboard", req.url));
  }

  // Portal routes require an organization (or an active impersonation)
  if (isPortalRoute && !session.user.organizationId) {
    const imp = await decodeImpersonationCookie(req.cookies.get(IMPERSONATION_COOKIE)?.value);
    if (imp && imp.adminId === session.user.id && imp.targetOrgId) {
      return NextResponse.next();
    }
    return NextResponse.redirect(new URL("/login", req.url));
  }

  return NextResponse.next();
});

export const config = {
  // 2026-09-22 — /api/auth se excluye aquí a propósito. El wrapper auth()
  // de NextAuth, al envolver TODO el middleware, resuelve la sesión (y con
  // ella el cookie de csrf-token) ANTES de que corra nuestro callback de
  // abajo — incluso para rutas que el callback luego deja pasar con
  // NextResponse.next() (como isAuthApiRoute). Como /api/auth/* no estaba
  // excluido del matcher, una sola petición a /api/auth/csrf (o al login)
  // terminaba pasando dos veces por la lógica de Auth.js: una en el
  // middleware (resolviendo req.auth) y otra en el route handler real de
  // /api/auth/[...nextauth]/route.ts — cada una generando su PROPIA cookie
  // (csrf-token, y en el login, el session-token). El navegador/cliente
  // recibía dos Set-Cookie del mismo nombre con valores distintos, lo que
  // producía "MissingCSRF" intermitente, y en el login exitoso duplicaba
  // también la cookie de sesión, inflando los headers de la respuesta lo
  // suficiente para que nginx los rechazara con "upstream sent too big
  // header" (502 Bad Gateway) — confirmado en vivo en el VPS de preview.
  // Excluir /api/auth aquí hace que esas rutas las maneje ÚNICAMENTE su
  // propio route handler, sin que el middleware las toque.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|manifest.webmanifest|sw.js|icons/|public|api/auth).*)",
  ],
};
