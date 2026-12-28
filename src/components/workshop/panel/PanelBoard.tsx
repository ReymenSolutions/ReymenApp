"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ChevronLeft, CircleCheckBig, FileText, HandCoins, Search, Wrench, type LucideIcon } from "lucide-react";
import { advanceWorkshopOrder, toggleWorkshopCash } from "@/actions/workshop";
import type { Board, ShopRow } from "@/lib/workshop/panel-board";
import { getErrorMessage } from "@/lib/user-error";
import { CollectionRefresh, ReviewNotice } from "../WorkshopCollection";
import { useRefreshSuccess } from "../useWorkshopAttempt";
import { CarIcon } from "../CarIcon";
import { ApproveForm } from "./ApproveForm";
import { CollectForm } from "./CollectForm";
import { NoticeReview } from "./NoticeReview";
import { ago, Empty, money, primary, secondary, WorkRow } from "./ui";

// El catálogo de marcas pesa: se descarga solo al recibir un auto.
const ReceiveVehicle = dynamic(() => import("./ReceiveVehicle").then((module) => module.ReceiveVehicle), { loading: () => <div className="h-16 rounded-2xl bg-slate-200/60" /> });

const STEPS = ["recibir", "cotizar", "autorizar", "taller", "cobrar"] as const;
type Step = (typeof STEPS)[number];
const root = "/portal/workshop?tab=panel";
type Props = { board: Board; es: boolean; scope: string; timezone: string; now: string };

export function PanelBoard(props: Props) {
  const { es } = props;
  const wanted = useSearchParams().get("do");
  const step = STEPS.find((item) => item === wanted) ?? null;
  const entered = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(step);
  useEffect(() => {
    if (previous.current === step) return;
    previous.current = step;
    heading.current?.closest("main")?.scrollTo({ top: 0 });
    // La búsqueda de recepción toma el foco por su cuenta.
    if (step !== "recibir") heading.current?.focus({ preventScroll: true });
  }, [step]);
  function open(next: Step) { entered.current = true; window.history.pushState(null, "", `${root}&do=${next}`); }
  function home() {
    if (entered.current) { entered.current = false; window.history.back(); }
    else window.history.replaceState(null, "", root);
  }
  const titles: Record<Step, string> = es
    ? { recibir: "Recibir un auto", cotizar: "Cotizar", autorizar: "Autorizaciones", taller: "En el taller", cobrar: "Cobrar y entregar" }
    : { recibir: "Receive a vehicle", cotizar: "Quote", autorizar: "Approvals", taller: "In the shop", cobrar: "Collect and deliver" };
  return <div className="text-slate-950">
    <CollectionRefresh />
    {step ? <section key={step} aria-labelledby="panel-step" className="mx-auto max-w-5xl motion-safe:animate-[pop-in_200ms_var(--ease-smooth)_both]">
      <button type="button" onClick={home} className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-base font-semibold text-blue-700 hover:underline"><ChevronLeft aria-hidden className="h-5 w-5" />{es ? "Panel" : "Overview"}</button>
      <h2 id="panel-step" ref={heading} tabIndex={-1} className="mb-6 mt-1 text-3xl font-bold tracking-tight outline-none sm:text-4xl">{titles[step]}</h2>
      {step === "recibir" && <ReceiveVehicle es={es} recent={props.board.recent} />}
      {step === "cotizar" && <QuoteList {...props} open={open} />}
      {step === "autorizar" && <ApproveList {...props} />}
      {step === "taller" && <ShopList {...props} />}
      {step === "cobrar" && <CollectList {...props} />}
    </section> : <Home {...props} titles={titles} heading={heading} open={open} />}
  </div>;
}

function Home({ board, es, titles, heading, open }: Props & { titles: Record<Step, string>; heading: React.RefObject<HTMLHeadingElement | null>; open: (step: Step) => void }) {
  const { quote, approve, shop, collect, cash } = board;
  const tiles: { step: Step; icon: LucideIcon; count: number; text: string; alert?: string }[] = [
    { step: "cotizar", icon: FileText, count: quote.count, text: quote.requests ? (es ? `Esperan precio, ${quote.requests} del sitio` : `Waiting for a price, ${quote.requests} from the site`) : (es ? "Esperan precio" : "Waiting for a price") },
    { step: "autorizar", icon: CircleCheckBig, count: approve.count, text: es ? "Falta que contesten" : "Waiting on the customer", alert: approve.expiring ? (es ? `${approve.expiring} por vencer` : `${approve.expiring} expiring`) : undefined },
    { step: "taller", icon: Wrench, count: shop.count, text: es ? "En proceso" : "In progress" },
    { step: "cobrar", icon: HandCoins, count: collect.count, text: es ? "Trabajo terminado" : "Work finished", alert: collect.notices ? (es ? `${collect.notices} ${collect.notices === 1 ? "pago" : "pagos"} por revisar` : `${collect.notices} to review`) : undefined },
  ];
  const tile = "flex min-w-0 rounded-[1.25rem] p-4 text-left transition-[background-color,border-color,transform] duration-200 ease-out active:scale-[0.985] motion-reduce:transform-none sm:p-6 xl:p-7";
  return <div className="flex min-h-[calc(100dvh-13.5rem-var(--test-banner-height,0px))] flex-col gap-4">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h2 ref={heading} tabIndex={-1} className="text-3xl font-bold tracking-tight outline-none sm:text-4xl">{es ? "¿Qué vas a hacer?" : "What do you need to do?"}</h2>
      <form action="/portal/workshop#workshop-results" className="relative hidden w-80 md:block">
        <input type="hidden" name="tab" value="vehicles" />
        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-600" />
        <input name="q" type="search" aria-label={es ? "Buscar un auto" : "Find a vehicle"} placeholder={es ? "Placas, nombre o teléfono" : "Plate, name or phone"} className="min-h-12 w-full rounded-xl border border-slate-300 bg-white pl-12 pr-4 text-base text-slate-950 placeholder:text-slate-500" />
      </form>
    </div>
    {board.webAppointments > 0 && <Link href="/portal/workshop?tab=quotes&view=pending#citas-sitio" className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3 text-base font-semibold text-amber-950 hover:bg-amber-100">
      <span>{es ? (board.webAppointments === 1 ? "Un cliente pidió cita en línea y falta confirmarla" : `${board.webAppointments} clientes pidieron cita en línea y falta confirmarlas`) : `${board.webAppointments} online ${board.webAppointments === 1 ? "appointment" : "appointments"} to confirm`}</span><span className="underline underline-offset-4">{es ? "Revisar" : "Review"}</span>
    </Link>}
    <div className="grid flex-1 grid-cols-2 grid-rows-[auto_1fr_1fr] gap-3 sm:gap-4 lg:grid-cols-[1.15fr_1fr_1fr] lg:grid-rows-2">
      <button type="button" onClick={() => open("recibir")} className={tile + " col-span-2 min-h-28 items-center gap-5 lg:col-span-1 lg:row-span-2 lg:flex-col lg:items-start lg:justify-between bg-[#0a63c9] text-[#fff] hover:bg-[#0856b0]"}>
        <CarIcon aria-hidden className="h-12 w-12 shrink-0 lg:h-20 lg:w-20" strokeWidth={1.4} />
        <span><span className="block text-2xl font-semibold leading-tight tracking-tight sm:text-3xl xl:text-4xl">{titles.recibir}</span><span className="mt-1 block text-base sm:text-lg">{es ? "Cliente nuevo o conocido" : "New or returning customer"}</span></span>
      </button>
      {tiles.map(({ step, icon: Icon, count, text, alert }) => <button key={step} type="button" onClick={() => open(step)} className={tile + " min-h-36 flex-col justify-between gap-3 border border-slate-200 bg-white hover:border-[#4b93e6]"}>
        <span className="flex w-full items-start justify-between gap-2">
          <Icon aria-hidden className="h-9 w-9 text-slate-700 sm:h-11 sm:w-11" strokeWidth={1.6} />
          {count > 0 && <span aria-hidden className="text-4xl font-semibold leading-none tracking-tight tabular-nums sm:text-6xl">{count}</span>}
        </span>
        <span className="min-w-0">
          <span className="block text-xl font-semibold leading-tight tracking-tight sm:text-2xl xl:text-3xl">{titles[step]}</span>
          <span className={`mt-1 block text-sm sm:text-base xl:text-lg ${alert ? "font-semibold text-amber-800" : "text-slate-700"}`}>{count ? <><span className="sr-only">{count}. </span>{alert ?? text}</> : (es ? "Sin pendientes" : "Nothing pending")}</span>
        </span>
      </button>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-base text-slate-700">
      <form action={toggleWorkshopCash} className="flex flex-wrap items-center gap-x-4">
        <p>{es ? "Hoy entraron" : "Received today"} <strong className="font-semibold tabular-nums text-slate-950">{money(board.incomeToday, es)}</strong>. {cash.open ? (cash.overdue ? (es ? "Falta cerrar la caja de un día anterior" : "An earlier cash shift is still open") : (es ? "Caja abierta" : "Cash box open")) : (es ? "Caja cerrada" : "Cash box closed")}</p>
        <input type="hidden" name="opened" value={cash.openedAt} />
        <button name="action" value={cash.open ? "close" : "open"} className="min-h-11 font-semibold text-blue-700 underline-offset-4 hover:underline">{cash.open ? (es ? "Cerrar caja" : "Close cash box") : (es ? "Abrir caja" : "Open cash box")}</button>
      </form>
      <Link href={root + "&view=resumen"} className="inline-flex min-h-11 items-center font-semibold text-blue-700 underline-offset-4 hover:underline">{es ? "Ver ingresos y órdenes recientes" : "See income and recent orders"}</Link>
    </div>
  </div>;
}

const list = "space-y-3";
function More({ shown, total, href, es }: { shown: number; total: number; href: string; es: boolean }) {
  return total > shown ? <p className="pt-3 text-center text-base text-slate-700">{es ? `Se muestran ${shown} de ${total}.` : `Showing ${shown} of ${total}.`} <Link className="font-semibold text-blue-700 underline" href={href}>{es ? "Ver todos" : "View all"}</Link></p> : null;
}

function QuoteList({ board, es, now, open }: Props & { open: (step: Step) => void }) {
  const { rows, count } = board.quote;
  const state = { request: es ? "Solicitud del sitio" : "Website request", received: es ? "Recibido en el taller" : "Received at the shop", mechanic: es ? "Preparada por el mecánico, falta el precio" : "Prepared by the mechanic, price missing", issue: es ? "Borrador, falta asignar folio" : "Draft, number missing", send: es ? "Lista, falta enviarla al cliente" : "Ready, not sent yet" };
  if (!rows.length) return <Empty title={es ? "No hay nada por cotizar" : "Nothing to quote"} text={es ? "Aquí aparecen los autos recibidos y las solicitudes del sitio." : "Received vehicles and website requests appear here."}><button type="button" className={primary} onClick={() => open("recibir")}>{es ? "Recibir un auto" : "Receive a vehicle"}</button></Empty>;
  return <><ul className={list}>{rows.map((row) => <WorkRow key={row.key} row={row} detail={row.detail || undefined}
    meta={<>{state[row.kind]}. {ago(row.since, now, es)}</>}
    action={<Link href={row.href} className={primary}>{row.kind === "issue" ? (es ? "Terminar" : "Finish") : row.kind === "send" ? (es ? "Enviar" : "Send") : (es ? "Cotizar" : "Quote")}</Link>} />)}</ul>
    <More es={es} shown={rows.length} total={count} href="/portal/workshop?tab=quotes" /></>;
}

function ApproveList({ board, es, timezone }: Props) {
  const { rows, count } = board.approve;
  const [active, setActive] = useState("");
  const refresh = useRefreshSuccess();
  if (!rows.length) return <Empty title={es ? "Nadie está por contestar" : "No answers pending"} text={es ? "Las cotizaciones enviadas aparecen aquí hasta que el cliente las autoriza." : "Sent quotes stay here until the customer approves them."} />;
  return <><ul className={list}>{rows.map((row) => {
    const expired = row.daysLeft <= 0;
    return <WorkRow key={row.id} row={row} detail={row.service}
      meta={<><strong className="font-semibold text-slate-950">{money(row.total, es)}</strong>{`, ${row.folio}. `}<span className={row.daysLeft <= 2 ? "font-semibold text-amber-800" : ""}>{expired ? (es ? "Ya venció" : "Expired") : row.daysLeft === 1 ? (es ? "Vence en 1 día" : "Expires in 1 day") : (es ? `Vence en ${row.daysLeft} días` : `Expires in ${row.daysLeft} days`)}</span>{" "}<Link href={row.href} className="font-semibold text-blue-700 underline underline-offset-4">{es ? "Ver cotización" : "View quote"}</Link></>}
      action={active === row.id ? undefined : expired ? <Link href={row.href} className={secondary}>{es ? "Actualizar precio" : "Update price"}</Link> : <button type="button" className={primary} onClick={() => setActive(row.id)}>{row.approved ? (es ? "Crear orden" : "Create order") : (es ? "Ya autorizó" : "Approved")}</button>}>
      {active === row.id && <ApproveForm row={row} es={es} timezone={timezone} onCancel={() => setActive("")} onDone={(folio) => { refresh(es ? `Orden ${folio} creada. Ya está en el taller.` : `Order ${folio} created. It is now in the shop.`); setActive(""); }} />}
    </WorkRow>;
  })}</ul><More es={es} shown={rows.length} total={count} href="/portal/workshop?tab=quotes&view=mine&status=ENVIADA" /></>;
}

function ShopList({ board, es }: Props) {
  const { rows, count } = board.shop;
  const router = useRouter();
  const refresh = useRefreshSuccess();
  const [busy, setBusy] = useState("");
  const stages = es ? ["Recepción", "Diagnóstico", "Reparación"] : ["Intake", "Diagnosis", "Repair"];
  const next = es ? ["Pasar a diagnóstico", "Iniciar reparación", "Marcar como listo"] : ["Move to diagnosis", "Start repair", "Mark as ready"];
  const complete = es ? { intake: "Completar recepción", diagnosis: "Escribir diagnóstico", photo: "Agregar foto" } : { intake: "Complete intake", diagnosis: "Write diagnosis", photo: "Add photo" };
  async function advance(row: ShopRow) {
    setBusy(row.id);
    try {
      await advanceWorkshopOrder(row.id, (["DIAGNOSTICO", "EN_REPARACION", "LISTA_PARA_ENTREGA"] as const)[row.stage], row.version);
      refresh(es ? [`${row.car} pasó a diagnóstico`, `Reparación de ${row.car} iniciada`, `${row.car} está listo para entregar`][row.stage] : `${row.car} updated`);
    } catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo actualizar" : "Could not update")); router.refresh(); }
    finally { setBusy(""); }
  }
  if (!rows.length) return <Empty title={es ? "No hay autos en proceso" : "No vehicles in progress"} text={es ? "Cuando un cliente autoriza su cotización, el auto aparece aquí." : "Vehicles appear here once their quote is approved."} />;
  return <><ul className={list}>{rows.map((row) => <WorkRow key={row.id} row={row} detail={row.detail}
    meta={<div className="space-y-2 pt-1">
      <div className="flex max-w-md gap-1.5" role="img" aria-label={(es ? "Etapa: " : "Stage: ") + stages[row.stage]}>{stages.map((name, index) => <span key={name} className="flex-1"><span className={`block h-1.5 rounded-full ${index <= row.stage ? "bg-[#2f80e0]" : "bg-slate-300"}`} /><span className={`mt-1 block text-sm ${index === row.stage ? "font-semibold text-slate-950" : "text-slate-600"}`}>{name}</span></span>)}</div>
      <Link href={row.href} className="font-semibold text-blue-700 underline underline-offset-4">{es ? "Ver orden" : "View order"} {row.folio}</Link>
    </div>}
    action={row.missing ? <Link href={row.href} className={primary}>{complete[row.missing]}</Link> : <button type="button" className={primary} disabled={!!busy} onClick={() => void advance(row)}>{busy === row.id ? (es ? "Guardando…" : "Saving…") : next[row.stage]}</button>} />)}</ul>
    <More es={es} shown={rows.length} total={count} href="/portal/workshop?tab=orders&status=active" /></>;
}

function CollectList({ board, es, scope, timezone }: Props) {
  const { rows, count } = board.collect;
  const [active, setActive] = useState("");
  const refresh = useRefreshSuccess();
  const methods = es ? { EFECTIVO: "en efectivo", TRANSFERENCIA: "por transferencia", TARJETA: "con tarjeta" } : { EFECTIVO: "in cash", TRANSFERENCIA: "by transfer", TARJETA: "by card" };
  if (!rows.length) return <Empty title={es ? "No hay autos por entregar" : "No vehicles to deliver"} text={es ? "Los autos terminados aparecen aquí para cobrarlos y entregarlos." : "Finished vehicles appear here for payment and delivery."} />;
  return <><ul className={list}>{rows.map((row) => {
    const owes = Number(row.balance) > 0, link = "font-semibold text-blue-700 underline underline-offset-4";
    const waiting = row.hoursReady === null ? (row.ready ? "" : es ? "Aún no está listo" : "Not ready yet") : row.hoursReady < 1 ? (es ? "Listo hace un momento" : "Just finished") : row.hoursReady < 48 ? (es ? `Listo hace ${row.hoursReady} h` : `Ready for ${row.hoursReady} h`) : (es ? `Listo hace ${Math.floor(row.hoursReady / 24)} días` : `Ready for ${Math.floor(row.hoursReady / 24)} days`);
    return <WorkRow key={row.id} row={row} detail={owes ? <>{es ? "Debe " : "Owes "}<strong className="font-semibold text-slate-950">{money(row.balance, es)}</strong></> : (es ? "Pagado" : "Paid")}
      meta={<>{waiting && <span className={row.late ? "font-semibold text-amber-800" : ""}>{waiting}. </span>}<Link href={row.href} className={link}>{es ? "Ver orden" : "View order"} {row.folio}</Link></>}
      action={row.notices.length || active === row.id ? undefined : owes ? <button type="button" className={primary} onClick={() => setActive(row.id)}>{es ? "Cobrar" : "Collect"}</button> : row.ready ? <Link href={row.href} className={primary}>{es ? "Entregar" : "Deliver"}</Link> : undefined}>
      {row.notices.length ? <div className="space-y-5">{row.notices.map((notice) => <div key={notice.id} className="space-y-3">
        <p className="text-base text-slate-800">{es ? `${notice.by ?? "Un usuario anterior"} avisó que recibió ` : `${notice.by ?? "A former user"} reported receiving `}<strong>{money(notice.amount, es)}</strong> {methods[notice.method]}{notice.advance ? (es ? " como anticipo" : " as a deposit") : ""}, {new Date(notice.at).toLocaleString(es ? "es-MX" : "en-US", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" })}</p>
        <NoticeReview id={notice.id} es={es} amount={notice.amount} onDone={refresh} />
      </div>)}</div>
        : active === row.id ? <CollectForm row={row} es={es} scope={scope} onCancel={() => setActive("")} onDone={(paid) => { refresh(es ? `Pago de ${paid} registrado` : `Payment of ${paid} recorded`); setActive(""); }} />
        : row.due ? <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700"><ReviewNotice id={row.id} snooze es={es} /><Link className={link} href={`${row.href}&review=cancel#order-${row.id}`}>{es ? "Revisar cancelación" : "Review cancellation"}</Link></div> : null}
    </WorkRow>;
  })}</ul><More es={es} shown={rows.length} total={count} href="/portal/workshop?tab=orders&status=handover" /></>;
}
