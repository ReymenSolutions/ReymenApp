// Base en memoria para probar la lógica del chat sin PostgreSQL. Cubre solo las consultas que usa el chat y respeta las
// llaves únicas. No simula candados ni concurrencia: eso lo prueban las pruebas de integración.
type Row = Record<string, unknown>;

function matches(row: Row, where: Row = {}, related: (row: Row, name: string) => Row | undefined): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (want === undefined) return true;
    if (key === "OR") return (want as Row[]).some((w) => matches(row, w, related));
    if (key === "conversation") {
      const parent = related(row, key);
      return !!parent && matches(parent, want as Row, related);
    }
    const value = row[key] ?? null;
    if (want && typeof want === "object" && !(want instanceof Date)) {
      const op = want as { in?: unknown[]; not?: unknown; startsWith?: string };
      if (op.in) return op.in.includes(value);
      if ("not" in op) return value !== op.not;
      if (op.startsWith !== undefined) return typeof value === "string" && value.startsWith(op.startsWith);
      throw new Error(`Filtro sin simular: ${key}`);
    }
    return value === want;
  });
}

export function createFakeChatDb() {
  let seq = 0;
  const tables = { conversation: [] as Row[], message: [] as Row[], lead: [] as Row[] };
  const related = (row: Row, name: string) => (name === "conversation" ? tables.conversation.find((c) => c.id === row.conversationId) : undefined);
  const defaults: Record<keyof typeof tables, Row> = {
    conversation: { status: "OPEN", aiHandled: true, assignedToId: null, leadId: null, channelConnectionId: null, contactPhone: null, contactHandle: null, escalatedAt: null, unreadCount: 0, subject: null },
    message: { externalId: null, metadata: null },
    lead: { phone: null, email: null, deletedAt: null, externalId: null, metadata: null, doNotContact: false },
  };
  const unique: Record<keyof typeof tables, string[][]> = { conversation: [], message: [["conversationId", "externalId"]], lead: [["organizationId", "externalId"]] };

  const model = (name: keyof typeof tables) => {
    const rows = tables[name];
    const find = (where?: Row) => rows.filter((r) => matches(r, where, related));
    const apply = (row: Row, data: Row) => {
      for (const [k, v] of Object.entries(data)) {
        if (v === undefined) continue;
        row[k] = v && typeof v === "object" && "increment" in v ? Number(row[k] ?? 0) + Number((v as { increment: number }).increment) : v;
      }
      return row;
    };
    const ordered = (list: Row[], orderBy: unknown) => (JSON.stringify(orderBy ?? "").includes("desc") ? [...list].reverse() : list);
    return {
      findFirst: async (a: { where?: Row; orderBy?: unknown } = {}) => ({ ...ordered(find(a.where), a.orderBy)[0] } as Row).id ? { ...ordered(find(a.where), a.orderBy)[0] } : null,
      findFirstOrThrow: async (a: { where?: Row }) => {
        const row = find(a.where)[0];
        if (!row) throw new Error(`${name} no encontrado`);
        return { ...row };
      },
      findUnique: async (a: { where: Row }) => {
        const [key, value] = Object.entries(a.where)[0];
        return find(key.includes("_") ? (value as Row) : a.where)[0] ?? null;
      },
      findMany: async (a: { where?: Row; orderBy?: unknown; take?: number } = {}) => ordered(find(a.where), a.orderBy).slice(0, a.take).map((r) => ({ ...r })),
      count: async (a: { where?: Row } = {}) => find(a.where).length,
      create: async (a: { data: Row }) => {
        for (const keys of unique[name]) {
          if (keys.every((k) => a.data[k] != null) && rows.some((r) => keys.every((k) => r[k] === a.data[k]))) throw new Error(`Llave repetida: ${keys.join(",")}`);
        }
        const row = apply({ ...defaults[name], id: `${name}_${++seq}`, createdAt: new Date(seq) }, a.data);
        rows.push(row);
        return { ...row };
      },
      update: async (a: { where: Row; data: Row }) => {
        const row = find(a.where)[0];
        if (!row) throw new Error(`${name} no encontrado`);
        return { ...apply(row, a.data) };
      },
      updateMany: async (a: { where: Row; data: Row }) => {
        const list = find(a.where);
        list.forEach((r) => apply(r, a.data));
        return { count: list.length };
      },
    };
  };
  const client = {
    conversation: model("conversation"),
    message: model("message"),
    lead: model("lead"),
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    $transaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
      // Si la transacción falla, no queda nada a medias.
      const before = Object.fromEntries(Object.entries(tables).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))])) as typeof tables;
      try {
        return await work(client);
      } catch (error) {
        for (const k of Object.keys(tables) as (keyof typeof tables)[]) tables[k].splice(0, tables[k].length, ...before[k]);
        throw error;
      }
    },
  };
  return { client, tables, reset: () => Object.values(tables).forEach((rows) => rows.splice(0)) };
}
