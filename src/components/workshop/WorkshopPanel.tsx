import Link from "next/link";
import {
  ArrowRight,
  Box,
  Calculator,
  CalendarDays,
  CarFront,
  ChartNoAxesColumnIncreasing,
  ChevronRight,
  ClipboardList,
  Coins,
  CreditCard,
  ReceiptText,
  ShoppingCart,
  SquareCheck,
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
  counts: number[];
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
  counts,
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
  const [orders, amounts] = await Promise.all([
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
        vehicle: { select: { marca: true, modelo: true, placas: true } },
      },
    }),
    prisma.$queryRaw<{ bucket: string; amount: number }[]>`
      SELECT to_char((fecha AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, ${hourly ? "HH24" : "YYYY-MM-DD"}) AS bucket, SUM(monto)::float8 AS amount
      FROM "WorkshopCashMovement" WHERE "organizationId" = ${organizationId} AND tipo = 'INGRESO' AND fecha >= ${period.from} AND fecha < ${period.to}
      GROUP BY 1`,
  ]);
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
  const metrics = [
    {
      label: t("Órdenes activas", "Active orders"),
      icon: ClipboardList,
      url: href("orders", { status: "active" }),
    },
    {
      label: t("Listas para entregar", "Ready for delivery"),
      icon: SquareCheck,
      url: href("orders", { status: "ready" }),
    },
    {
      label: t("Cotizaciones pendientes", "Pending quotes"),
      icon: ReceiptText,
      url: href("quotes", { view: "mine", status: "pending" }),
    },
    {
      label: t("Vehículos", "Vehicles"),
      icon: CarFront,
      url: href("vehicles"),
    },
    {
      label: t("Compras", "Purchases"),
      icon: ShoppingCart,
      url: href("purchases"),
    },
  ];
  const shortcuts = [
    {
      label: t("Nueva cotización", "New quote"),
      icon: ReceiptText,
      url: base + "/quotes/new",
    },
    {
      label: t("Nuevo vehículo", "New vehicle"),
      icon: CarFront,
      url: base + "?tab=vehicles#new-vehicle",
    },
    {
      label: t("Crear compra", "Create purchase"),
      icon: ShoppingCart,
      url: base + "?tab=purchases#new-purchase",
    },
    {
      label: t("Registrar ingreso", "Record income"),
      icon: Coins,
      url: base + "?tab=orders&status=collect",
    },
    {
      label: t("Registrar gasto", "Record expense"),
      icon: CreditCard,
      url: base + "?tab=purchases&view=paid#new-purchase",
    },
    {
      label: t("Ver inventario", "View inventory"),
      icon: Box,
      url: base + "?tab=inventory",
    },
  ];
  return (
    <div className="space-y-4 text-[#f8fafc]">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {metrics.map(({ label, icon: Icon, url }, i) => (
          <Link
            key={label}
            href={url}
            className={
              card +
              " flex items-center gap-4 transition-colors hover:border-sky-400 focus-visible:outline-sky-400"
            }
          >
            <Icon size={35} strokeWidth={1.45} aria-hidden />
            <div className="flex-1">
              <p className="text-xs uppercase">{label}</p>
              <strong className="text-2xl">{counts[i]}</strong>
            </div>
            <ChevronRight size={17} />
          </Link>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[
          {
            label: t("Balance de caja", "Cash balance"),
            value: balance,
            icon: Coins,
            action: t("Abrir caja", "Open cash box"),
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
              {t("Sin órdenes en este periodo.", "No orders in this period.")}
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
                  {[o.vehicle.marca, o.vehicle.modelo, o.vehicle.placas]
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
          <WorkshopIncomeChart points={points} es={es} />
        </section>
        <section className={card}>
          <h2 className="mb-4 flex items-center gap-2 font-semibold">
            <Zap />
            {t("Accesos rápidos", "Quick actions")}
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {shortcuts.map(({ label, icon: Icon, url }) => (
              <Link
                key={label}
                href={url}
                className={button + " flex-col px-1 text-center"}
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
