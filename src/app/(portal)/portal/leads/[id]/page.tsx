import Link from "next/link";
import { stageOptionsFor } from "@/lib/pipelines";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, GitBranch, StickyNote, ArrowRightLeft, Home, Contact, ListTodo, CarFront } from "lucide-react";
import { auth } from "@/lib/auth";
import { getServerT, getServerLang } from "@/lib/i18n-server";
import { prisma } from "@/lib/prisma";
import { hasModule, requireModule } from "@/lib/modules";
import { getLeadAiActions } from "@/lib/lead-ai-actions";
import { findPotentialDuplicateLeads } from "@/lib/duplicate-detection";
import { can } from "@/lib/permissions";
import { LeadRow as Row, LeadSection as Section, LeadStat as Stat } from "@/components/portal/LeadSections";
import { LeadTabs, type LeadTabKey } from "@/components/portal/LeadTabs";
import { LeadHeaderCard } from "@/components/portal/LeadHeaderCard";
import { LeadAgentSuggestions } from "@/components/portal/LeadAgentSuggestions";
import { LeadTagsEditor } from "@/components/portal/LeadTagsEditor";
import { LeadDoNotContactToggle } from "@/components/portal/LeadDoNotContactToggle";
import { LeadTimeline } from "@/components/portal/LeadTimeline";
import { getLeadTimeline, TIMELINE_PAGE } from "@/lib/lead-timeline";
import { LeadCustomFieldsPanel } from "@/components/portal/LeadCustomFieldsPanel";
import { getActiveCustomFields } from "@/lib/custom-fields-db";
import { inputValue } from "@/lib/custom-fields";
import { formatPhone } from "@/lib/phone";
import { LeadNotesPanel } from "@/components/portal/LeadNotesPanel";
import { LeadDuplicatesPanel } from "@/components/portal/LeadDuplicatesPanel";
import { CreateOpportunityDialog } from "@/components/portal/CreateOpportunityDialog";
import { NewTaskButton } from "@/components/portal/tasks/NewTaskButton";
import { TaskList } from "@/components/portal/tasks/TaskList";
import { getLeadTasks, toTaskItem } from "@/lib/tasks";
import { LeadSearchProfiles } from "@/components/realty/LeadSearchProfiles";
import { getLeadSearchViews, getLeadSuggestionViews } from "@/lib/realty/lead-profile";
import { formatCurrency, formatDate, formatDateInTz } from "@/lib/utils";
import { resaleStatusForLead } from "@/lib/resale/lead-status";
import { ConvertLeadButton } from "@/components/workshop/ConvertLeadButton";
import { ResaleCrmGlossary } from "@/components/resale/CrmGlossary";
import type { UserRole } from "@prisma/client";

export default async function LeadDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; tab?: string }> }) {
  const session = await auth();
  if (!session?.user.organizationId) return redirect("/login");
  await requireModule(session.user.organizationId, "CRM");

  const { id } = await params;
  const { t: timelineParam, tab: tabParam } = await searchParams;
  // «Ver más» del historial recarga la página con ?t=; ?tab= deja abierta la pestaña correcta.
  const initialTab: LeadTabKey = tabParam === "activity" || tabParam === "data" ? tabParam : "summary";
  const timelineLimit = Math.min(300, Math.max(TIMELINE_PAGE, Number(timelineParam) || TIMELINE_PAGE));
  const orgId = session.user.organizationId;

  const lead = await prisma.lead.findFirst({ where: { id, organizationId: orgId, deletedAt: null } });
  if (!lead) return notFound();

  const [t, lang, opportunities, notes, stages, users, duplicates, timeline, customFields, aiActions, tasks, org, workshopRequests] = await Promise.all([
    getServerT(),
    getServerLang(),
    prisma.opportunity.findMany({
      where: { leadId: lead.id },
      orderBy: { updatedAt: "desc" },
      include: { pipelineStage: { select: { id: true, name: true } }, owner: { select: { name: true, email: true } } },
    }),
    prisma.note.findMany({
      where: { leadId: lead.id },
      orderBy: { createdAt: "desc" },
      include: { author: { select: { id: true, name: true, email: true } } },
    }),
    stageOptionsFor(orgId).then((rows) => rows.map(({ id, name }) => ({ id, name }))),
    prisma.user.findMany({ where: { organizationId: orgId, isActive: true }, select: { id: true, name: true, email: true }, orderBy: { createdAt: "asc" } }),
    findPotentialDuplicateLeads(orgId, lead, lead.id),
    getLeadTimeline(lead, timelineLimit),
    getActiveCustomFields(orgId),
    getLeadAiActions(orgId, lead.id),
    getLeadTasks(orgId, lead.id),
    prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true } }),
    hasModule(orgId, "WORKSHOP").then((enabled) => enabled
      ? prisma.workshopLeadRequest.findMany({
          where: { organizationId: orgId, leadId: lead.id },
          select: { id: true, createdAt: true, marca: true, modelo: true, anio: true, placas: true, kilometraje: true, servicioFalla: true, vehicleId: true },
          orderBy: { createdAt: "desc" },
          take: 10,
        })
      : []),
  ]);

  // Taller: el mismo cliente que leen Vehículos y Cotizaciones, con lo que sigue desde aquí.
  const workshop = await hasModule(orgId, "WORKSHOP");
  const workshopCustomer = workshop ? await prisma.customer.findFirst({ where: { organizationId: orgId, OR: [{ leadId: lead.id }, ...(lead.phoneKey ? [{ phoneKey: lead.phoneKey }] : [])] }, select: { id: true, name: true, workshopVehicles: { select: { id: true, marca: true, modelo: true, anio: true, placas: true }, orderBy: { createdAt: "desc" }, take: 10 } } }) : null;
  const canConvert = ["OWNER", "ADMIN", "SUPER_ADMIN"].includes(session.user.role);
  const searchViews = await getLeadSearchViews(orgId, lead.id, lang === "en" ? "en" : "es");
  const searchSuggestions = searchViews ? await getLeadSuggestionViews(orgId, lead.id, lang === "en" ? "en" : "es") : [];
  const canManageOpps = can(session.user.role as UserRole, "opportunities:manage");
  const canManageTasks = can(session.user.role as UserRole, "tasks:manage");
  const currentUser = { id: session.user.id, role: session.user.role as UserRole };
  const tz = org?.timezone ?? "America/Mexico_City";
  const nowIso = new Date().toISOString();
  const stageOptions = stages.map((s) => ({ id: s.id, name: s.name }));
  const es = lang === "es";
  // Reventa (ronda 6): estado vigente por producto arriba; las notas quedan como historial de eventos pasados.
  const resaleRows = (await hasModule(orgId, "RESALE")) ? await resaleStatusForLead(orgId, lead.id, es ? "es" : "en") : [];
  const L = es
    ? {
        back: t.leadsTitle,
        statOpen: "Oportunidades abiertas",
        statValue: "Valor en juego",
        statNotes: "Notas",
        statLast: "Última actividad",
        none: "Sin actividad",
        oppTitle: "Oportunidades",
        oppHint: "Ventas o servicios en curso con esta persona. Crea una cuando muestre interés real.",
        oppEmpty: "Aún no hay oportunidades con este contacto.",
        searchHint: "Lo que busca en una propiedad. Sirve para sugerirle opciones.",
        notesTitle: "Notas",
        notesHint: "Apuntes internos: solo tu equipo los ve.",
        timelineTitle: "Historial",
        timelineHint: "Todo lo que ha pasado con este contacto, lo más reciente primero.",
        dataTitle: "Datos del contacto",
        dataHint: "Etiquetas y preferencias para organizarlo.",
        email: "Correo",
        phone: "Teléfono",
        source: "Origen",
        created: "Alta",
        tags: "Etiquetas",
        tagsHint: "Palabras para encontrarlo y agruparlo después.",
        extra: "Datos adicionales",
        tabSummary: "Resumen",
        tabActivity: "Actividad",
        tabData: "Datos",
        tabsLabel: "Secciones de la ficha",
      }
    : {
        back: t.leadsTitle,
        statOpen: "Open opportunities",
        statValue: "Value at stake",
        statNotes: "Notes",
        statLast: "Last activity",
        none: "No activity",
        oppTitle: "Opportunities",
        oppHint: "Sales or services in progress with this person. Create one when they show real interest.",
        oppEmpty: "No opportunities with this contact yet.",
        searchHint: "What they're looking for in a property. Used to suggest options.",
        notesTitle: "Notes",
        notesHint: "Internal notes: only your team can see them.",
        timelineTitle: "History",
        timelineHint: "Everything that has happened with this contact, newest first.",
        dataTitle: "Contact details",
        dataHint: "Tags and preferences to organize them.",
        email: "Email",
        phone: "Phone",
        source: "Source",
        created: "Created",
        tags: "Tags",
        tagsHint: "Words to find and group them later.",
        extra: "Additional details",
        tabSummary: "Summary",
        tabActivity: "Activity",
        tabData: "Details",
        tabsLabel: "Contact sections",
      };
  // Si la pestaña Datos solo tiene la tarjeta de contacto, ocupa todo el ancho en lugar de media pantalla.
  const soloContact = customFields.length === 0 && duplicates.length === 0;
  const openOpps = opportunities.filter((o) => !o.closedAt);
  const currencies = [...new Set(openOpps.filter((o) => o.amount != null).map((o) => o.currency))];
  const openValue = openOpps.reduce((a, o) => a + (o.amount ?? 0), 0);
  const lastActivity = timeline.events[0]?.date ?? null;
  const canOperateRealty = can(session.user.role as UserRole, "realty:operate");
  const fixedLead = { id: lead.id, name: lead.name, email: lead.email, phone: lead.phone };

  return (
    <div className="space-y-5">
      <Link href="/portal/leads" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {L.back}
      </Link>

      <LeadHeaderCard
        lead={{ id: lead.id, name: lead.name, status: lead.status, email: lead.email, phone: lead.phone, doNotContact: lead.doNotContact, source: lead.source, since: formatDateInTz(lead.createdAt, tz, lang) }}
        canUpdateStatus={can(session.user.role as UserRole, "leads:update_status")}
        canDelete={can(session.user.role as UserRole, "leads:delete")}
      />

      <ResaleCrmGlossary where="lead" />
      <LeadAgentSuggestions actions={aiActions} canManage={canManageOpps} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={L.statOpen} value={String(openOpps.length)} />
        <Stat label={L.statValue} value={currencies.length === 1 ? formatCurrency(openValue, currencies[0]) : "—"} />
        <Stat label={L.statNotes} value={String(notes.length)} />
        <Stat label={L.statLast} value={lastActivity ? formatDateInTz(lastActivity, tz, lang) : L.none} />
      </div>

      <LeadTabs
        initial={initialTab}
        label={L.tabsLabel}
        labels={{ summary: L.tabSummary, activity: L.tabActivity, data: L.tabData }}
        counts={{ activity: notes.length, data: duplicates.length }}
        panels={{
          summary: (
            <div className="space-y-5">
            {resaleRows.length > 0 && (
              <div className="rounded-xl border-2 border-emerald-200 bg-white p-4" data-testid="resale-current-status">
                <p className="text-base font-bold text-slate-900">{es ? "Reventa: estado actual" : "Resale: current status"}</p>
                <p className="text-xs text-slate-500">{es ? "Esto es lo que vale hoy. Las notas (pestaña «Actividad») son el historial de lo que pasó en su momento." : "This is what's true today. Notes (Activity tab) are the history of past events."}</p>
                <ul className="mt-2 divide-y divide-slate-100">
                  {resaleRows.map((r) => (
                    <li key={r.inquiryId} className="py-2">
                      {r.productGone ? <p className="text-sm font-semibold text-slate-900">{r.productTitle}</p> : <Link href={`/portal/reventa/producto/${r.productId}`} className="text-sm font-semibold text-blue-700 underline">{r.productTitle}</Link>}
                      <p className={r.tone === "green" ? "text-sm font-bold text-emerald-700" : r.tone === "blue" ? "text-sm font-bold text-blue-700" : r.tone === "amber" ? "text-sm font-bold text-amber-800" : "text-sm font-bold text-slate-600"}>{r.headline}</p>
                      {r.detail && <p className="text-xs text-slate-600">{r.detail}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {workshop && <Section icon={CarFront} title={es ? "Cliente del taller" : "Workshop customer"} hint={workshopCustomer ? (es ? "Ya es cliente: registra su auto y cotízale." : "Already a customer: add their vehicle and quote.") : (es ? "Conviértelo en cliente para registrar su auto y cotizarle." : "Convert to customer to add their vehicle and quote.")}>
              {workshopCustomer ? <div className="space-y-3 text-sm">
                {workshopCustomer.workshopVehicles.length > 0 && <ul className="divide-y divide-slate-100">{workshopCustomer.workshopVehicles.map((v) => <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><Link className="font-semibold text-blue-800 underline" href={`/portal/workshop/vehicles/${v.id}`}>{[v.marca, v.modelo, v.anio, v.placas].filter(Boolean).join(" · ")}</Link>{canConvert && <Link className="text-blue-800 underline" href={`/portal/workshop/quotes/new?vehicleId=${v.id}`}>{es ? "Cotizar" : "Quote"}</Link>}</li>)}</ul>}
                {canConvert && <Link className="inline-block rounded-md border border-slate-300 px-4 py-2 font-semibold text-blue-800" href={`/portal/workshop?tab=vehicles&customerId=${workshopCustomer.id}#new-vehicle`}>{es ? "Agregar vehículo" : "Add vehicle"}</Link>}
              </div> : !lead.phoneKey || lead.phoneKey.length < 10 ? <p className="text-sm text-slate-600">{es ? "Falta un teléfono de 10 dígitos para convertirlo en cliente." : "A 10-digit phone is needed to convert to customer."}</p>
                : canConvert ? <ConvertLeadButton leadId={lead.id} es={es} /> : <p className="text-sm text-slate-600">{es ? "El dueño o un administrador puede convertirlo." : "The owner or an administrator can convert them."}</p>}
            </Section>}
            {workshopRequests.length > 0 && <Section icon={CarFront} title={es ? "Solicitudes del taller" : "Workshop requests"} hint={es ? "Datos enviados desde la web de Taller Wolf; confirma el vehículo con el cliente antes de cotizar." : "Details sent from the Taller Wolf website; confirm the vehicle with the customer before quoting."}>
              <ul className="divide-y divide-slate-100">
                {workshopRequests.map((request) => <li key={request.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-semibold text-slate-900">{request.marca} {request.modelo} {request.anio} · {request.placas ?? (es ? "Placas pendientes" : "Plates pending")}</p>
                    <span className="text-xs text-slate-500">{formatDateInTz(request.createdAt, tz, lang)}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{request.kilometraje == null ? (es ? "Kilometraje pendiente" : "Mileage pending") : `${request.kilometraje.toLocaleString(es ? "es-MX" : "en-US")} km`} · {request.servicioFalla}</p>
                  <Link href={request.vehicleId ? `/portal/workshop/vehicles/${request.vehicleId}` : "/portal/workshop?tab=vehicles"} className="mt-1 inline-block text-xs font-semibold text-blue-700 underline">{request.vehicleId ? (es ? "Ver vehículo" : "View vehicle") : (es ? "Preparar en Workshop" : "Prepare in Workshop")}</Link>
                </li>)}
              </ul>
            </Section>}
            {lead.source === "reventa" && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-slate-700" data-testid="resale-crm-help">
                <p className="font-semibold text-blue-900">{es ? "Este contacto viene de Reventa" : "This contact comes from Resale"}</p>
                <p className="mt-1">{es
                  ? "«Oportunidades» = cada producto por el que preguntó. «Valor en juego» = el precio publicado de esos productos. La etapa dice en qué va: Contactado = preguntó · Calificado = ofreció · Propuesta = apartó · Ganado = compró · Perdido = no compró."
                  : "“Opportunities” = each product they asked about. “Value at stake” = the listed price of those products. The stage shows progress: Contacted = asked · Qualified = made an offer · Proposal = on hold · Won = bought · Lost = didn't buy."}</p>
              </div>
            )}
            <Section
              icon={ListTodo}
              title={es ? "Tareas" : "Tasks"}
              hint={es ? "Lo que sigue con este contacto: llamadas, mensajes, reuniones." : "Next steps with this contact: calls, messages, meetings."}
              action={canManageTasks ? <NewTaskButton users={users} currentUser={currentUser} fixedLead={fixedLead} opportunities={opportunities.filter((o) => !o.closedAt).map((o) => ({ id: o.id, title: o.title }))} variant="outline" /> : undefined}
            >
              <div className="-mx-4 sm:-mx-5" data-testid="lead-tasks">
                <TaskList
                  tasks={tasks.map(toTaskItem)}
                  users={users}
                  currentUser={currentUser}
                  timeZone={tz}
                  now={nowIso}
                  showLead={false}
                  opportunities={opportunities.filter((o) => !o.closedAt).map((o) => ({ id: o.id, title: o.title }))}
                  readOnly={!canManageTasks}
                  emptyText={es ? "Sin tareas para este contacto." : "No tasks for this contact."}
                />
              </div>
            </Section>
            <div className={searchViews ? "grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2" : ""}>
              <Section icon={GitBranch} title={L.oppTitle} hint={L.oppHint} action={canManageOpps ? <CreateOpportunityDialog stages={stageOptions} users={users} fixedLead={fixedLead} /> : undefined}>
                {opportunities.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500">{L.oppEmpty}</p>
                ) : (
                  <div className="space-y-2">
                    {opportunities.map((opp) => (
                      <div key={opp.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 p-3 text-sm">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{opp.title}</p>
                          <p className="text-xs text-slate-500">
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{opp.pipelineStage.name}</span>
                            {" · "}{opp.owner?.name ?? opp.owner?.email ?? "—"}
                            {opp.estimatedCloseDate && ` · ${formatDate(opp.estimatedCloseDate, lang)}`}
                          </p>
                        </div>
                        <span className="flex-shrink-0 font-semibold text-slate-900">{opp.amount != null ? formatCurrency(opp.amount, opp.currency) : "—"}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Section>

              {searchViews && (
                <Section icon={Home} title={es ? "Lo que busca" : "What they're looking for"} hint={L.searchHint}>
                  <LeadSearchProfiles views={searchViews} suggestions={searchSuggestions} leadId={lead.id} canOperate={canOperateRealty} lang={lang === "en" ? "en" : "es"} hideTitle />
                </Section>
              )}

            </div>
            </div>
          ),
          activity: (
            <>
              <Section icon={StickyNote} title={L.notesTitle} hint={resaleRows.length > 0 ? (es ? "Historial: cada nota dice lo que pasó en su momento (puede ya no ser cierto). Lo vigente está en «Reventa: estado actual», en Resumen." : "History: each note says what happened at the time (it may no longer be true). What's current is in “Resale: current status”, in Summary.") : L.notesHint}>
                <LeadNotesPanel
                  timeZone={tz}
                  leadId={lead.id}
                  initialNotes={notes.map((n) => ({
                    id: n.id,
                    content: n.content,
                    createdAt: n.createdAt,
                    authorName: n.author?.name ?? n.author?.email ?? null,
                    canDelete: n.authorId === session.user.id || ["OWNER", "ADMIN", "SUPER_ADMIN", "MANAGER"].includes(session.user.role),
                  }))}
                />
              </Section>

              <Section icon={ArrowRightLeft} title={L.timelineTitle} hint={L.timelineHint}>
                <LeadTimeline events={timeline.events} hasMore={timeline.hasMore} moreHref={`/portal/leads/${lead.id}?tab=activity&t=${timelineLimit + TIMELINE_PAGE}`} lang={lang === "en" ? "en" : "es"} timeZone={tz} />
              </Section>
            </>
          ),
          data: (
            <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
      <Section icon={Contact} title={L.dataTitle} hint={L.dataHint} className={soloContact ? "lg:col-span-2" : ""}>
        <dl className={soloContact ? "grid gap-x-10 gap-y-2.5 sm:grid-cols-2" : "space-y-2.5"}>
          <Row label={L.email}>{lead.email ?? "—"}</Row>
          <Row label={L.phone}>{lead.phone ? formatPhone(lead.phone) : "—"}</Row>
          <Row label={L.source}>{lead.source ?? "manual"}</Row>
          <Row label={L.created}>{formatDateInTz(lead.createdAt, tz, lang)}</Row>
        </dl>
        {lead.notes && <p className="mt-3 border-t border-slate-100 pt-3 text-sm text-slate-600">{lead.notes}</p>}
        <div className="mt-3 border-t border-slate-100 pt-3">
          <p className="text-sm font-medium text-slate-700">{L.tags}</p>
          <p className="mb-2 text-xs text-slate-500">{L.tagsHint}</p>
          <LeadTagsEditor leadId={lead.id} initialTags={lead.tags} />
        </div>
        <div className="mt-3 border-t border-slate-100 pt-3">
          <LeadDoNotContactToggle leadId={lead.id} initialDoNotContact={lead.doNotContact} />
        </div>
      </Section>

      {customFields.length > 0 && (
        <Section icon={Contact} title={L.extra} hint={es ? "Campos propios de tu negocio." : "Fields specific to your business."}>
          <LeadCustomFieldsPanel
            leadId={lead.id}
            canEdit={can(session.user.role as UserRole, "leads:create")}
            canDelete={can(session.user.role as UserRole, "settings:manage")}
            fields={customFields.map((f) => ({
              id: f.id,
              key: f.key,
              label: f.label,
              type: f.type,
              options: f.options,
              value: inputValue(f, (lead.customFields as Record<string, unknown> | null)?.[f.key]),
            }))}
          />
        </Section>
      )}

      <LeadDuplicatesPanel leadId={lead.id} duplicates={duplicates.map((d) => ({ id: d.id, name: d.name, email: d.email, phone: d.phone }))} />
            </div>
          ),
        }}
      />
    </div>
  );
}
