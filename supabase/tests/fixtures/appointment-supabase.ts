type Row = Record<string, any>;
type Result = { data: Row[] | Row | null; error: null };

export let tables: Record<string, Row[]> = {};
export let updates: { table: string; values: Row }[] = [];

export function seed(data: Record<string, Row[]>) {
  tables = structuredClone(data);
  updates = [];
}

class Query {
  private filters: ((row: Row) => boolean)[] = [];
  private values: Row | null = null;
  constructor(private table: string) {}
  select() { return this; }
  order() { return this; }
  or() { return this; }
  eq(key: string, value: unknown) { this.filters.push(r => r[key] === value); return this; }
  neq(key: string, value: unknown) { this.filters.push(r => r[key] !== value); return this; }
  in(key: string, values: unknown[]) { this.filters.push(r => values.includes(r[key])); return this; }
  gte(key: string, value: string) { this.filters.push(r => r[key] >= value); return this; }
  lte(key: string, value: string) { this.filters.push(r => r[key] <= value); return this; }
  lt(key: string, value: string) { this.filters.push(r => r[key] < value); return this; }
  gt(key: string, value: string) { this.filters.push(r => r[key] > value); return this; }
  update(values: Row) { this.values = values; return this; }
  private result(): Result {
    const rows = (tables[this.table] || []).filter(r => this.filters.every(f => f(r)));
    if (this.values && rows.length) {
      rows.forEach(r => Object.assign(r, this.values));
      updates.push({ table: this.table, values: this.values });
    }
    return { data: rows, error: null };
  }
  single() { return Promise.resolve({ data: (this.result().data as Row[])[0] || null, error: null }); }
  maybeSingle() { return this.single(); }
  then(resolve: (value: Result) => unknown, reject?: (reason: unknown) => unknown) {
    return Promise.resolve(this.result()).then(resolve, reject);
  }
}

// Match the dynamic PostgREST client used by the handlers.
export function createClient(..._args: unknown[]): any {
  return { from: (table: string) => new Query(table) };
}
