import { vehicleLabel } from "@/lib/workshop/vehicle-identity";
import { toggleWorkshopCash } from "@/actions/workshop";
import { WorkshopPractice } from "./WorkshopPractice";
import { CollectionRefresh, ReviewNotice } from "./WorkshopCollection";
import {
  collectionAlertsWhere,
  DAY_MS,
} from "@/lib/workshop/collection-reminders";
import Link from "next/link";
import {
  ArrowRight,
  Calculator,
  CalendarDays,
  CarFront,
  ChartNoAxesColumnIncreasing,
  ChevronRight,
  ClipboardList,
  Coins,
  CreditCard,
  ReceiptText,
  TrendingUp,
  Zap,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { resolvePeriod } from "@/lib/loyalty/period";
import { WorkshopIncomeChart } from "./WorkshopIncomeChart";

const base = "/portal/workshop";
const card =
  "rounded-2xl border border-[#243447] bg-gradient-to-br from-[#18283a] to-[#101e2f] p-4 shadow-sm";
const button =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[#304154] bg-[#192b3d] px-3 py-2 text-sm font-medium hover:bg-[#253c52]";
const states: Record<string, [string, string]> = {
  RECEPCION: ["Recepción", "Intake"],
  DIAGNOSTICO: ["Diagnóstico", "Diagnosis"],
  ESPERA_AUTORIZACION: ["Espera autorización", "Awaiting approval"],
  EN_REPARACION: ["En reparación", "Under repair"],
  LISTA_PARA_ENTREGA: ["Lista para entregar", "Ready for delivery"],
  ENTREGADA: ["Entregada", "Delivered"],
  CANCELADA: ["Cancelada", "Canceled"],
};

type Props = {
  organizationId: string;
  timezone: string;
  es: boolean;
  ready: number;
  pending: number;
  balance: string;
  income: string;
  params: Record<string, string>;
  chart?: string;
  now: Date;
  dateRange: { gte?: Date; lt?: Date };
};

export async function WorkshopPanel({
  organizationId,
  timezone,
  es,
  ready,
  pending,
  balance,
  income,
  params,
  chart,
  now,
  dateRange,
}: Props) {
  const t = (spanish: string, english: string) => (es ? spanish : english);
  const fmt = new Intl.NumberFormat(es ? "es-MX" : "en-US", {
    style: "currency",
    currency: "MXN",
    currencyDisplay: "narrowSymbol",
  });
  const money = (value: string) => fmt.format(Number(value)) + " MXN";
  const period = resolvePeriod(
    { p: chart === "7d" || chart === "30d" ? chart : "today" },
    timezone,
    now,
  );
  const hourly = period.key === "today";
  const [
    orders,
    amounts,
    settings,
    pricedService,
    firstQuote,
    firstOrder,
    alerts,
    expiring,
  ] = await Promise.all([
    prisma.workshopWorkOrder.findMany({
      where: { organizationId, createdAt: dateRange },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 4,
      select: {
        id: true,
        folio: true,
        estado: true,
        saldo: true,
        createdAt: true,
        vehicle: { select: { id:true, marca: true, modelo: true, placas: true, vin:true, identificacionAlterna:true } },
      },
    }),
    prisma.$queryRaw<{ bucket: string; amount: number }[]>`
      SELECT to_char((fecha AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, ${hourly ? "HH24" : "YYYY-MM-DD"}) AS bucket, SUM(monto)::float8 AS amount
      FROM "WorkshopCashMovement" WHERE "organizationId" = ${organizationId} AND tipo = 'INGRESO' AND fecha >= ${period.from} AND fecha < ${period.to}
      GROUP BY 1`,
    prisma.workshopSettings.findUnique({
      where: { organizationId },
      select: { cajaAbiertaEn: true, cajaCerradaEn: true },
    }),
    prisma.workshopService.findFirst({
      where: { organizationId, active: true, precioVentaNeto: { not: null } },
      select: { id: true },
    }),
    prisma.workshopQuote.findFirst({
      where: { organizationId },
      select: { id: true },
    }),
    prisma.workshopWorkOrder.findFirst({
      where: { organizationId },
      select: { id: true },
    }),
    prisma.workshopWorkOrder.findMany({
      where: collectionAlertsWhere(organizationId, now),
      orderBy: [{ listaEn: "asc" }, { id: "asc" }],
      select: {
        id: true,
        folio: true,
        estado: true,
        listaEn: true,
        remindAfter: true,
        saldo: true,
        customer: { select: { name: true } },
        vehicle: { select: { id:true, marca: true, modelo: true, placas: true, vin:true, identificacionAlterna:true } },
        paymentNotices: {
          where: { reviewedAt: null },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            amount: true,
            method: true,
            advance: true,
            createdAt: true,
            reportedById: true,
          },
        },
      },
    }),
    prisma.$queryRaw<
      { count: number }[]
    >`SELECT count(*)::int AS count FROM "WorkshopQuote" WHERE "organizationId"=${organizationId} AND estado='ENVIADA' AND "enviadaEn" + "vigenciaDias" * interval '1 day' BETWEEN ${now} AND ${new Date(now.getTime() + 2 * 86400000)}`,
  ]);
  const reporterIds = [
    ...new Set(
      alerts.flatMap((order) =>
        order.paymentNotices.map((notice) => notice.reportedById),
      ),
    ),
  ];
  const reporters = reporterIds.length
    ? await prisma.user.findMany({
        where: { organizationId, id: { in: reporterIds } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const reporterNames = new Map(
    reporters.map((user) => [user.id, user.name || user.email]),
  );
  const values = new Map(amounts.map((row) => [row.bucket, row.amount]));
  const buckets = hourly
    ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"))
    : period.days;
  const points = buckets.map((key) => ({
    label: hourly ? key + ":00" : key.slice(5),
    amount: values.get(key) ?? 0,
  }));
  const href = (tab: string, extra: Record<string, string> = {}) =>
    base + "?" + new URLSearchParams({ ...params, tab, ...extra });
  const cashOpen = !!settings?.cajaAbiertaEn && !settings.cajaCerradaEn;
  const closedToday =
    !!settings?.cajaCerradaEn &&
    settings.cajaCerradaEn >= resolvePeriod({ p: "today" }, timezone, now).from;
  const overdueCash =
    cashOpen &&
    settings!.cajaAbiertaEn! <
      resolvePeriod({ p: "today" }, timezone, now).from;
  const register = base + "?tab=vehicles#new-vehicle";
  const shortcuts = [
    {
      label: t("Registrar auto que llegó", "Check in vehicle"),
      icon: CarFront,
      url: register,
    },
    {
      label: t("Nueva cotización", "New quote"),
      icon: ReceiptText,
      url: base + "/quotes/new",
    },
    {
      label: t("Cobrar / entregar auto", "Collect / deliver vehicle"),
      icon: Coins,
      url: base + "?tab=orders&status=handover",
    },
    {
      label: t("Registrar gasto", "Record expense"),
      icon: CreditCard,
      url: base + "?tab=purchases&view=paid#new-purchase",
    },
  ];
  const checklist = [
    {
      done: !!settings?.cajaAbiertaEn,
      label: t("Abre caja", "Open cash box"),
      url: "#cash-shift",
    },
    {
      done: !!pricedService,
      label: t("Agrega tus servicios con precio", "Set your service prices"),
      url: base + "?tab=settings",
    },
    {
      done: !!firstQuote,
      label: t("Haz tu primera cotización", "Make your first quote"),
      url: base + "/quotes/new",
    },
  ];
  return (
    <div className="space-y-4 text-[#f8fafc]">
      <section className={card + " space-y-3"}>
        <h1 className="text-2xl font-semibold">
          {t("Workshop · ¿Qué hago hoy?", "Workshop · What should I do today?")}
        </h1>
        <form
          action={base + "#workshop-results"}
          className="flex flex-wrap gap-2"
        >
          <input type="hidden" name="tab" value="vehicles" />
          <input
            name="q"
            type="search"
            aria-label={t("Buscar auto", "Find vehicle")}
            placeholder={t(
              "Busca por placa, nombre o teléfono",
              "Search by plate, name or phone",
            )}
            className="min-w-0 grow rounded-lg bg-white px-4 py-3 text-base text-slate-900"
          />
          <button className={button}>{t("Buscar", "Search")}</button>
        </form>
        {pending > 0 && (
          <Link
            className={button + " w-full justify-between"}
            href={base + "?tab=quotes&view=pending"}
          >
            {pending} {t("por atender", "awaiting quote")}{" "}
            <strong>{t("Cotizar →", "Quote →")}</strong>
          </Link>
        )}
        {ready > 0 && (
          <Link
            className={button + " w-full justify-between"}
            href={base + "?tab=orders&status=ready"}
          >
            {ready}{" "}
            {t("autos listos para entregar", "vehicles ready for pickup")}{" "}
          </Link>
        )}
        <CollectionRefresh />
        {alerts.map((order) => {
          const hours = order.listaEn
            ? Math.floor(
                (now.getTime() - order.listaEn.getTime()) / (DAY_MS / 24),
              )
            : 0;
          const due =
            order.estado === "LISTA_PARA_ENTREGA" &&
            hours >= 24 &&
            order.saldo.gt(0) &&
            (!order.remindAfter || order.remindAfter <= now);
          const late =
            order.estado === "LISTA_PARA_ENTREGA" &&
            order.listaEn &&
            now.getTime() - order.listaEn.getTime() > 2 * DAY_MS;
          const url =
            base + "?tab=orders&orderId=" + encodeURIComponent(order.id);
          return (
            <article
              key={order.id}
              className="space-y-2 rounded-lg border border-slate-500 p-3"
            >
              <h3 className="font-semibold">
                {[
                  order.vehicle.marca,
                  order.vehicle.modelo,
                  vehicleLabel(order.vehicle,es),
                ]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                · {order.customer.name || order.folio}
              </h3>
              <p>
                {order.folio} · {t("Saldo", "Balance")}:{" "}
                {money(order.saldo.toString())}
              </p>
              {order.estado === "LISTA_PARA_ENTREGA" && order.listaEn && (
                <p>
                  {t("Listo para entregar hace", "Ready for pickup for")}{" "}
                  {hours} h
                  {late && " · " + t("Pendiente de recoger", "Awaiting pickup")}
                </p>
              )}
              {order.paymentNotices.map((n) => (
                <div
                  key={n.id}
                  className="space-y-2 border-t border-slate-500 pt-2"
                >
                  <p>
                    {n.advance
                      ? t("Anticipo reportado", "Deposit reported")
                      : t("Pago reportado", "Payment reported")}
                    : {money(n.amount.toString())} ·{" "}
                    {es
                      ? {
                          EFECTIVO: "Efectivo",
                          TRANSFERENCIA: "Transferencia",
                          TARJETA: "Tarjeta",
                        }[n.method]
                      : {
                          EFECTIVO: "Cash",
                          TRANSFERENCIA: "Transfer",
                          TARJETA: "Card",
                        }[n.method]}{" "}
                    ·{" "}
                    {n.createdAt.toLocaleString(es ? "es-MX" : "en-US", {
                      timeZone: timezone,
                    })}
                  </p>
                  <p>
                    {t("Reportó", "Reported by")}:{" "}
                    {reporterNames.get(n.reportedById) ??
                      t("Usuario anterior", "Former user")}
                  </p>
                  <ReviewNotice id={n.id} es={es} folio={order.folio} amount={n.amount.toFixed(2)}/>
                  <a className="underline" href={"/portal/workshop?tab=orders&orderId="+order.id}>{t("Revisar y corregir en la orden","Review and correct on order")}</a>
                </div>
              ))}
              {due && (
                <div className="space-y-2">
                  <strong>
                    {t("Cobro por confirmar", "Payment to confirm")}
                  </strong>
                  <div className="flex flex-wrap gap-2">
                    {!order.paymentNotices.length && (
                      <Link
                        className={button}
                        href={url + "#payment-" + order.id}
                      >
                        {t(
                          "Registrar pago recibido",
                          "Record received payment",
                        )}
                      </Link>
                    )}
                    <ReviewNotice id={order.id} snooze es={es} />
                    <Link
                      className={button}
                      href={url + "&review=cancel#order-" + order.id}
                    >
                      {t("Revisar cancelación", "Review cancellation")}
                    </Link>
                  </div>
                </div>
              )}
            </article>
          );
        })}
        {expiring[0]?.count > 0 && (
          <Link
            className={button}
            href={base + "?tab=quotes&view=mine&status=expiring"}
          >
            {expiring[0].count} ·{" "}
            {t(
              "Cotizaciones que vencen en 48 h",
              "Quotes expiring within 48 h",
            )}
          </Link>
        )}
        <form
          id="cash-shift"
          action={toggleWorkshopCash}
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            {cashOpen
              ? overdueCash
                ? t(
                    "Caja pendiente de cierre de un día anterior",
                    "Cash box still open from a previous day",
                  )
                : t("Caja abierta", "Cash box open")
              : closedToday
                ? t("Caja cerrada por hoy", "Cash box closed today")
                : t("Caja sin abrir", "Cash box closed")}
          </span>
          <input
            type="hidden"
            name="opened"
            value={settings?.cajaAbiertaEn?.toISOString() ?? ""}
          />
          <button
            name="action"
            value={cashOpen ? "close" : "open"}
            className={button}
          >
            {cashOpen
              ? t("Cerrar caja", "Close cash box")
              : t("Abrir caja", "Open cash box")}
          </button>
        </form>
        {!pending &&
          !ready &&
          !alerts.length &&
          !expiring[0]?.count &&
          (cashOpen || closedToday) &&
          !overdueCash && (
            <p>
              {t(
                "No tienes pendientes. ¿Llegó un auto?",
                "All caught up. Has a vehicle arrived?",
              )}{" "}
              <Link href={register} className={button}>
                {t("Registrar auto", "Register vehicle")}
              </Link>
            </p>
          )}
      </section>
      {checklist.some((item) => !item.done) && (
        <section className={card}>
          <h2 className="font-bold">{t("Primer uso", "Getting started")}</h2>
          <ol>
            {checklist.map((item, i) => (
              <li key={item.url}>
                <Link href={item.url} className="block py-2">
                  {item.done ? "✓" : "○"} {i + 1}. {item.label}
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      <WorkshopPractice es={es} />
      <div className="grid gap-4 md:grid-cols-2">
        {[
          {
            label: t("Balance de caja", "Cash balance"),
            value: balance,
            icon: Coins,
            action: t("Ver caja", "View cash box"),
            actionIcon: Calculator,
            url: base + "?tab=cash",
          },
          {
            label:
              params.p === "today"
                ? t("Ingresos de hoy", "Today's income")
                : t("Ingresos del periodo", "Period income"),
            value: income,
            icon: TrendingUp,
            action: t("Ver reportes", "View reports"),
            actionIcon: ChartNoAxesColumnIncreasing,
            url: href("cash", { status: "income" }),
          },
        ].map(
          ({ label, value, icon: Icon, action, actionIcon: Action, url }) => (
            <div
              key={label}
              className={card + " flex flex-wrap items-center gap-3"}
            >
              <Icon size={34} />
              <div className="grow">
                <p className="text-xs uppercase">{label}</p>
                <strong className="text-2xl">{money(value)}</strong>
              </div>
              <Link className={button} href={url}>
                <Action size={18} />
                {action}
              </Link>
            </div>
          ),
        )}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.55fr_1.5fr_1fr]">
        <section className={card}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold">
              <ClipboardList />
              {t("Órdenes recientes", "Recent orders")}
            </h2>
            <Link
              className="flex items-center gap-1 text-sm"
              href={href("orders")}
            >
              {t("Ver todas", "View all")} <ArrowRight size={16} />
            </Link>
          </div>
          {orders.length === 0 && (
            <p className="text-sm text-[#b7c9db]">
              <Link
                className={button}
                href={base + "?tab=quotes&view=mine&status=APROBADA"}
              >
                {firstOrder
                  ? t(
                      "Crear orden desde cotización aprobada",
                      "Create order from approved quote",
                    )
                  : t("Haz tu primera orden", "Create your first order")}
              </Link>
            </p>
          )}
          {orders.map((o) => (
            <Link
              key={o.id}
              href={
                base +
                "?tab=orders&q=" +
                encodeURIComponent(o.folio) +
                "#order-" +
                o.id
              }
              className={button + " mb-2 flex-wrap justify-start"}
            >
              <CarFront />
              <div className="grow">
                <strong>{o.folio}</strong>
                <p>
                  {[o.vehicle.marca, o.vehicle.modelo, vehicleLabel(o.vehicle,es)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <small>
                  {states[o.estado]?.[es ? 0 : 1]} ·{" "}
                  {o.createdAt.toLocaleDateString(es ? "es-MX" : "en-US", {
                    timeZone: timezone,
                  })}
                </small>
              </div>
              <span>
                {t("Saldo", "Due")} {money(o.saldo.toString())}
              </span>
              <ChevronRight size={16} />
            </Link>
          ))}
        </section>
        <section className={card + " min-w-0"}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <ChartNoAxesColumnIncreasing />
              {t("Ingresos", "Income")}
            </h2>
            <nav
              aria-label={t("Periodo de la gráfica", "Chart period")}
              className="flex items-center gap-1 text-xs"
            >
              <CalendarDays size={16} />
              {["today", "7d", "30d"].map((key, i) => (
                <Link
                  key={key}
                  scroll={false}
                  href={href("panel", { chart: key })}
                  aria-current={period.key === key ? "true" : undefined}
                  className={
                    "rounded-lg px-2 py-1.5 " +
                    (period.key === key ? "bg-[#065fbd]" : "hover:bg-[#26394d]")
                  }
                >
                  {
                    [
                      t("Hoy", "Today"),
                      t("7 días", "7 days"),
                      t("30 días", "30 days"),
                    ][i]
                  }
                </Link>
              ))}
            </nav>
          </div>
          {amounts.length ? (
            <WorkshopIncomeChart points={points} es={es} />
          ) : (
            <p className="py-6">
              {hourly
                ? t("Aún no hay ingresos hoy", "No income yet today")
                : t(
                    "Aún no hay ingresos en este periodo",
                    "No income in this period yet",
                  )}
            </p>
          )}
        </section>
        <section className={card}>
          <h2 className="mb-4 flex items-center gap-2 font-semibold">
            <Zap />
            {t("Accesos rápidos", "Quick actions")}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {shortcuts.map(({ label, icon: Icon, url }) => (
              <Link
                key={label}
                href={url}
                className={button + " min-h-24 flex-col px-2 text-center"}
              >
                <Icon size={23} strokeWidth={1.5} />
                {label}
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
