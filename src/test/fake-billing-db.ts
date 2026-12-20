// Base en memoria para probar el cobro sin PostgreSQL. Cubre solo las consultas que usa y las llaves únicas; una transacción
// que falla se deshace. No simula candados ni concurrencia: eso lo prueban las pruebas con PostgreSQL.
type Row = Record<string, unknown>;
const TABLES = ["organization", "billingPayment", "auditLog", "plan", "planRevision", "stripeContractPrice", "organizationModule", "user"] as const;
type Table = (typeof TABLES)[number];
const UNIQUE: Partial<Record<Table, string[][]>> = { billingPayment: [["organizationId", "externalRef"]], organization: [["stripeSubscriptionId"], ["stripeCustomerId"]], stripeContractPrice: [["stripePriceId"]] };
type Args = { where?: Row; data?: Row; select?: Row; include?: Row; orderBy?: unknown; take?: number };

export function createFakeBillingDb() {
  let seq = 0;
  const tables = Object.fromEntries(TABLES.map((t) => [t, [] as Row[]])) as Record<Table, Row[]>;
  const num = (v: unknown) => (v instanceof Date ? v.getTime() : (v as number));
  const dig = (value: unknown, path: string[]) => path.reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Row)[k] : undefined), value);

  const matches = (row: Row, where: Row = {}): boolean => Object.entries(where).every(([key, want]) => {
    if (want === undefined) return true;
    if (key === "OR") return (want as Row[]).some((w) => matches(row, w));
    // Llave única compuesta: { a_b: { a, b } }.
    if (key.includes("_") && want && typeof want === "object") return matches(row, want as Row);
    const value = row[key] ?? null;
    if (want instanceof Date) return num(value) === want.getTime();
    if (!want || typeof want !== "object") return value === want;
    const w = want as Row;
    if ("path" in w) return dig(value, w.path as string[]) === w.equals;
    return Object.entries(w).every(([op, arg]) => {
      if (op === "in") return (arg as unknown[]).includes(value);
      if (op === "not") return value !== arg;
      if (op === "lt") return value !== null && num(value) < num(arg);
      if (op === "lte") return value !== null && num(value) <= num(arg);
      throw new Error(`Filtro sin simular: ${key}.${op}`);
    });
  });
  const read = (table: Table, row: Row): Row => ({
    ...row,
    ...(table === "planRevision" ? { plan: tables.plan.find((p) => p.id === row.planId) } : {}),
    ...(table === "organization" ? { _count: { stripeContractPrices: tables.stripeContractPrice.filter((c) => c.organizationId === row.id).length } } : {}),
  });
  const apply = (row: Row, data: Row) => {
    for (const [k, v] of Object.entries(data)) if (v !== undefined) row[k] = v && typeof v === "object" && "increment" in v ? Number(row[k] ?? 0) + Number(v.increment) : v;
    return row;
  };
  const check = (table: Table, row: Row) => {
    for (const key of UNIQUE[table] ?? []) if (key.every((k) => row[k] != null) && tables[table].some((r) => r !== row && key.every((k) => r[k] === row[k]))) throw new Error(`Llave repetida: ${table}.${key.join("_")}`);
  };
  const model = (table: Table) => {
    const find = (a: Args = {}) => tables[table].filter((r) => matches(r, a.where));
    const first = (a?: Args) => { const list = find(a); const row = JSON.stringify(a?.orderBy ?? "").includes("desc") ? list.at(-1) : list[0]; return row ? read(table, row) : null; };
    const must = (a?: Args) => { const row = first(a); if (!row) throw new Error(`No existe: ${table}`); return row; };
    const create = (a: Args) => { const row: Row = { id: `${table}_${++seq}`, createdAt: new Date(), ...a.data }; check(table, row); tables[table].push(row); return read(table, row); };
    const change = (a: Args) => { const rows = find(a); for (const row of rows) { const before = { ...row }; apply(row, a.data!); try { check(table, row); } catch (e) { Object.assign(row, before); throw e; } } return rows; };
    return {
      findMany: async (a?: Args) => find(a).map((r) => read(table, r)),
      findFirst: async (a?: Args) => first(a),
      findUnique: async (a?: Args) => first(a),
      findUniqueOrThrow: async (a?: Args) => must(a),
      findFirstOrThrow: async (a?: Args) => must(a),
      count: async (a?: Args) => find(a).length,
      groupBy: async (): Promise<{ plan: string; _count: { id: number } }[]> => [],
      create: async (a: Args) => create(a),
      update: async (a: Args) => { const [row] = change(a); if (!row) throw new Error(`No existe: ${table}`); return read(table, row); },
      updateMany: async (a: Args) => ({ count: change(a).length }),
      upsert: async (a: Args & { create: Row; update: Row }) => { const row = find(a)[0]; return row ? read(table, apply(row, a.update)) : create({ data: a.create }); },
    };
  };
  const models = Object.fromEntries(TABLES.map((t) => [t, model(t)])) as Record<Table, ReturnType<typeof model>>;
  const client = {
    ...models,
    $queryRaw: async (): Promise<unknown[]> => [],
    $transaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
      const before = structuredClone(tables);
      try { return await work(client); } catch (error) { for (const t of TABLES) tables[t].splice(0, Infinity, ...before[t]); throw error; }
    },
  };
  return { client, tables, reset: () => { seq = 0; for (const t of TABLES) tables[t].length = 0; } };
}
