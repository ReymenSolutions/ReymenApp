// Base en memoria para probar la lógica del chat y de sus citas sin PostgreSQL. Cubre solo las consultas que usan y
// respeta las llaves únicas. No simula candados ni concurrencia: eso lo prueban las pruebas de integración.
type Row = Record<string, unknown>;
const TABLES = ["organization", "conversation", "message", "lead", "service", "availabilityRule", "appointment", "appointmentRequest", "auditLog", "domainEvent", "user", "webhookEvent", "appointmentNotice", "whatsappOptOut"] as const;
type Table = (typeof TABLES)[number];

/** Relación → [tabla, campo propio, campo de la otra]. */
const RELATIONS: Partial<Record<Table, Record<string, [Table, string, string]>>> = {
  message: { conversation: ["conversation", "conversationId", "id"] },
  appointment: { service: ["service", "serviceId", "id"], lead: ["lead", "leadId", "id"], request: ["appointmentRequest", "id", "appointmentId"] },
  appointmentRequest: { appointment: ["appointment", "appointmentId", "id"], organization: ["organization", "organizationId", "id"] },
  appointmentNotice: { request: ["appointmentRequest", "requestId", "id"] },
};
const DEFAULTS: Partial<Record<Table, Row>> = {
  conversation: { status: "OPEN", aiHandled: true, assignedToId: null, leadId: null, channelConnectionId: null, contactPhone: null, contactHandle: null, escalatedAt: null, unreadCount: 0, subject: null },
  message: { externalId: null, metadata: null },
  lead: { phone: null, email: null, deletedAt: null, externalId: null, metadata: null, doNotContact: false },
  appointment: { status: "SCHEDULED", leadId: null, serviceId: null, source: null },
  appointmentRequest: { status: "PENDING", version: 1, reviewNoticeAt: null, decidedAt: null, decidedById: null, whatsappConsentAt: null, whatsappConsentPhone: null, whatsappRevokedAt: null, requesterName: null, requesterPhone: null },
  appointmentNotice: { status: "SENDING", attempts: 1, detail: null },
  whatsappOptOut: { liftedAt: null },
};
const UNIQUE: Partial<Record<Table, string[][]>> = {
  message: [["conversationId", "externalId"]],
  lead: [["organizationId", "externalId"]],
  appointmentRequest: [["organizationId", "requestKey"], ["appointmentId"]],
  domainEvent: [["organizationId", "dedupeKey"]],
  appointmentNotice: [["organizationId", "dedupeKey"]],
  whatsappOptOut: [["organizationId", "phoneKey"]],
  webhookEvent: [["organizationId", "source", "externalEventId"], ["organizationId", "source", "replayKey"]],
};

export function createFakeChatDb() {
  let seq = 0;
  const tables = Object.fromEntries(TABLES.map((t) => [t, [] as Row[]])) as Record<Table, Row[]>;
  const related = (table: Table, row: Row, name: string) => {
    const [other, mine, theirs] = RELATIONS[table]![name];
    return { other, row: tables[other].find((r) => r[theirs] === row[mine]) };
  };
  const time = (v: unknown) => (v instanceof Date ? v.getTime() : (v as number));

  function matches(table: Table, row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, want]) => {
      if (want === undefined) return true;
      if (key === "OR") return (want as Row[]).some((w) => matches(table, row, w));
      if (table === "conversation" && key === "messages") {
        const { some } = want as { some: Row };
        return tables.message.some((m) => m.conversationId === row.id && matches("message", m, some));
      }
      if (RELATIONS[table]?.[key]) {
        const parent = related(table, row, key);
        return !!parent.row && matches(parent.other, parent.row, want as Row);
      }
      const value = row[key] ?? null;
      if (want instanceof Date) return time(value) === want.getTime();
      if (!want || typeof want !== "object") return value === want;
      return Object.entries(want as Row).every(([op, arg]) => {
        switch (op) {
          case "in": return (arg as unknown[]).includes(value);
          case "not": return value !== arg;
          case "startsWith": return typeof value === "string" && value.startsWith(arg as string);
          case "endsWith": return typeof value === "string" && value.endsWith(arg as string);
          case "lt": return value !== null && time(value) < time(arg);
          case "lte": return value !== null && time(value) <= time(arg);
          case "gt": return value !== null && time(value) > time(arg);
          case "gte": return value !== null && time(value) >= time(arg);
          default: throw new Error(`Filtro sin simular: ${key}.${op}`);
        }
      });
    });
  }
  function read(table: Table, row: Row, args: { select?: Row; include?: Row } = {}): Row {
    const out = { ...row };
    for (const [name, nested] of Object.entries({ ...args.select, ...args.include })) {
      if (nested && table === "conversation" && name === "messages") {
        const { where, orderBy, take } = nested as { where?: Row; orderBy?: unknown; take?: number };
        const list = tables.message.filter((m) => m.conversationId === row.id && matches("message", m, where));
        out.messages = (JSON.stringify(orderBy ?? "").includes("desc") ? list.reverse() : list).slice(0, take).map((m) => ({ ...m }));
        continue;
      }
      if (!nested || !RELATIONS[table]?.[name]) continue;
      const parent = related(table, row, name);
      out[name] = parent.row ? read(parent.other, parent.row, nested === true ? {} : (nested as Row)) : null;
    }
    return out;
  }
  function apply(row: Row, data: Row) {
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      row[k] = v && typeof v === "object" && "increment" in v ? Number(row[k] ?? 0) + Number((v as { increment: number }).increment) : v;
    }
    return row;
  }

  type Args = { where?: Row; select?: Row; include?: Row; orderBy?: unknown; take?: number };
  const model = (name: Table) => {
    const rows = tables[name];
    const find = (a: Args) => {
      const list = rows.filter((r) => matches(name, r, a.where));
      return JSON.stringify(a.orderBy ?? "").includes("desc") ? list.reverse() : list;
    };
    const first = (a: Args) => {
      const row = find(a)[0];
      return row ? read(name, row, a) : null;
    };
    const must = (row: Row | null | undefined) => {
      if (!row) throw new Error(`${name} no encontrado`);
      return row;
    };
    const byKey = (where: Row) => {
      const [key, value] = Object.entries(where)[0];
      return key.includes("_") ? (value as Row) : where;
    };
    const create = async (a: { data: Row; select?: Row }) => {
      for (const keys of UNIQUE[name] ?? []) {
        if (keys.every((k) => a.data[k] != null) && rows.some((r) => keys.every((k) => r[k] === a.data[k]))) throw new Error(`Llave repetida: ${keys.join(",")}`);
      }
      const row = apply({ ...DEFAULTS[name], id: `${name}_${String(++seq).padStart(6, "0")}`, createdAt: new Date(seq) }, a.data);
      rows.push(row);
      return { ...row };
    };
    return {
      findFirst: async (a: Args = {}) => first(a),
      findFirstOrThrow: async (a: Args) => must(first(a)),
      findUnique: async (a: { where: Row }) => first({ ...a, where: byKey(a.where) }),
      findUniqueOrThrow: async (a: { where: Row }) => must(first({ ...a, where: byKey(a.where) })),
      findMany: async (a: Args = {}) => find(a).slice(0, a.take).map((r) => read(name, r, a)),
      count: async (a: Args = {}) => find(a).length,
      create,
      createMany: async ({ data }: { data: Row[] }) => {
        let count = 0;
        for (const item of data) {
          if (UNIQUE[name]?.some((keys) => rows.some((r) => keys.every((k) => r[k] === item[k])))) continue;
          await create({ data: item });
          count++;
        }
        return { count };
      },
      deleteMany: async ({ where }: { where: Row }) => {
        const list = find({ where });
        for (const row of list) rows.splice(rows.indexOf(row), 1);
        return { count: list.length };
      },
      upsert: async (a: { where: Row; create: Row; update: Row }) => {
        const row = find({ where: byKey(a.where) })[0];
        return row ? { ...apply(row, a.update) } : create({ data: a.create });
      },
      update: async (a: { where: Row; data: Row }) => ({ ...apply(must(find(a)[0]), a.data) }),
      updateMany: async (a: { where: Row; data: Row }) => {
        const list = find(a);
        list.forEach((r) => apply(r, a.data));
        return { count: list.length };
      },
    };
  };

  const client = {
    ...(Object.fromEntries(TABLES.map((t) => [t, model(t)])) as Record<Table, ReturnType<typeof model>>),
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    $transaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
      // Si la transacción falla, no queda nada a medias.
      const before = TABLES.map((t) => tables[t].map((r) => ({ ...r })));
      try {
        return await work(client);
      } catch (error) {
        TABLES.forEach((t, i) => tables[t].splice(0, tables[t].length, ...before[i]));
        throw error;
      }
    },
  };
  return { client, tables, reset: () => TABLES.forEach((t) => tables[t].splice(0)) };
}
