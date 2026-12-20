import { sqlQuery } from './db';

const ALLOWED_TABLES = new Set([
  'projects',
  'subscriptions',
  'engine_usage',
  'generation_jobs',
  'voice_profiles',
]);

const ALLOWED_RPCS = new Set(['increment_generation_count']);

const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function assertIdent(name: string, label: string): string {
  if (!IDENT_RE.test(name)) {
    throw new Error(`Invalid ${label}: ${name}`);
  }
  return `"${name}"`;
}

function assertTable(table: string): string {
  if (!ALLOWED_TABLES.has(table)) {
    throw new Error(`Table not allowed: ${table}`);
  }
  return `"public"."${table}"`;
}

function parseSelectCols(cols?: string): string {
  if (!cols || cols.trim() === '*') return '*';
  return cols
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => (c === '*' ? '*' : assertIdent(c, 'column')))
    .join(', ');
}

type FilterOp =
  | { kind: 'op'; col: string; op: string; val: unknown }
  | { kind: 'in'; col: string; vals: unknown[] }
  | { kind: 'is'; col: string; val: null | boolean };

type OrderSpec = { col: string; ascending: boolean };

export interface QueryResult<T = any> {
  data: T;
  error: { message: string; code?: string } | null;
  count?: number | null;
}

class NeonQueryBuilder {
  private table: string;
  private enforceUserId: string | null;
  private mode: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private selectCols = '*';
  private returnSelect = false;
  private countExact = false;
  private headOnly = false;
  private payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
  private onConflictCol: string | null = null;
  private filters: FilterOp[] = [];
  private orders: OrderSpec[] = [];
  private limitVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(table: string, enforceUserId: string | null) {
    this.table = table;
    this.enforceUserId = enforceUserId;
  }

  select(columns = '*', opts?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.mode !== 'select') {
      this.returnSelect = true;
    }
    this.selectCols = columns;
    if (opts?.count === 'exact') this.countExact = true;
    if (opts?.head) this.headOnly = true;
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]) {
    this.mode = 'insert';
    this.payload = values;
    return this;
  }

  update(values: Record<string, unknown>) {
    this.mode = 'update';
    this.payload = values;
    return this;
  }

  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    opts?: { onConflict?: string }
  ) {
    this.mode = 'upsert';
    this.payload = values;
    this.onConflictCol = opts?.onConflict || null;
    return this;
  }

  delete() {
    this.mode = 'delete';
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push({ kind: 'op', col, op: '=', val });
    return this;
  }

  neq(col: string, val: unknown) {
    this.filters.push({ kind: 'op', col, op: '!=', val });
    return this;
  }

  gt(col: string, val: unknown) {
    this.filters.push({ kind: 'op', col, op: '>', val });
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push({ kind: 'op', col, op: '>=', val });
    return this;
  }

  lt(col: string, val: unknown) {
    this.filters.push({ kind: 'op', col, op: '<', val });
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push({ kind: 'op', col, op: '<=', val });
    return this;
  }

  in(col: string, vals: unknown[]) {
    this.filters.push({ kind: 'in', col, vals });
    return this;
  }

  is(col: string, val: null | boolean) {
    this.filters.push({ kind: 'is', col, val });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.limitVal = n;
    return this;
  }

  single() {
    this.singleMode = 'single';
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle';
    return this;
  }

  private buildWhere(params: unknown[]): string {
    const clauses: string[] = [];
    const effectiveFilters = [...this.filters];
    if (this.enforceUserId) {
      effectiveFilters.push({ kind: 'op', col: 'user_id', op: '=', val: this.enforceUserId });
    }
    for (const f of effectiveFilters) {
      const qcol = assertIdent(f.col, 'column');
      if (f.kind === 'op') {
        params.push(f.val);
        clauses.push(`${qcol} ${f.op} $${params.length}`);
      } else if (f.kind === 'in') {
        if (!f.vals.length) {
          clauses.push('FALSE');
        } else {
          const ph = f.vals.map((v) => {
            params.push(v);
            return `$${params.length}`;
          });
          clauses.push(`${qcol} IN (${ph.join(', ')})`);
        }
      } else if (f.kind === 'is') {
        if (f.val === null) clauses.push(`${qcol} IS NULL`);
        else clauses.push(`${qcol} IS ${f.val ? 'TRUE' : 'FALSE'}`);
      }
    }
    return clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  }

  async execute(): Promise<QueryResult> {
    try {
      const qTable = assertTable(this.table);
      const params: unknown[] = [];

      if (this.mode === 'select') {
        const whereSql = this.buildWhere(params);
        if (this.countExact && this.headOnly) {
          const res = await sqlQuery<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${qTable} ${whereSql}`, params);
          return { data: null, error: null, count: Number(res.rows[0]?.cnt ?? 0) };
        }
        const colsSql = parseSelectCols(this.selectCols);
        const orderSql = this.orders.length
          ? `ORDER BY ${this.orders.map((o) => `${assertIdent(o.col, 'column')} ${o.ascending ? 'ASC' : 'DESC'}`).join(', ')}`
          : '';
        const limitSql = this.limitVal !== null ? `LIMIT ${Math.max(0, Math.floor(this.limitVal))}` : '';
        const res = await sqlQuery(`SELECT ${colsSql} FROM ${qTable} ${whereSql} ${orderSql} ${limitSql}`, params);
        const count = this.countExact ? res.rows.length : null;
        return this.formatResult(res.rows, count);
      }

      if (this.mode === 'insert' || this.mode === 'upsert') {
        const rawRows = Array.isArray(this.payload) ? this.payload : [this.payload || {}];
        const rows = rawRows.map((r) => {
          const copy = { ...r };
          if (this.enforceUserId) copy.user_id = this.enforceUserId;
          return copy;
        });
        const cols = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
        const qCols = cols.map((c) => assertIdent(c, 'column')).join(', ');
        const valueTuples = rows.map((r) => {
          const ph = cols.map((c) => {
            const v = r[c];
            params.push(v === undefined ? null : v);
            return `$${params.length}`;
          });
          return `(${ph.join(', ')})`;
        });
        let conflictSql = '';
        if (this.mode === 'upsert' && this.onConflictCol) {
          const conflictCols = this.onConflictCol.split(',').map((c) => assertIdent(c.trim(), 'column')).join(', ');
          const conflictSet = new Set(this.onConflictCol.split(',').map((c) => c.trim()));
          const updateCols = cols.filter((c) => !conflictSet.has(c));
          conflictSql = updateCols.length
            ? `ON CONFLICT (${conflictCols}) DO UPDATE SET ${updateCols.map((c) => `${assertIdent(c, 'column')} = EXCLUDED.${assertIdent(c, 'column')}`).join(', ')}`
            : `ON CONFLICT (${conflictCols}) DO NOTHING`;
        }
        const retSql = this.returnSelect ? `RETURNING ${parseSelectCols(this.selectCols)}` : '';
        const res = await sqlQuery(`INSERT INTO ${qTable} (${qCols}) VALUES ${valueTuples.join(', ')} ${conflictSql} ${retSql}`, params);
        return this.returnSelect ? this.formatResult(res.rows, null) : { data: null, error: null };
      }

      if (this.mode === 'update') {
        const obj = (this.payload || {}) as Record<string, unknown>;
        const setParts = Object.entries(obj).map(([k, v]) => {
          params.push(v);
          return `${assertIdent(k, 'column')} = $${params.length}`;
        });
        const whereSql = this.buildWhere(params);
        const retSql = this.returnSelect ? `RETURNING ${parseSelectCols(this.selectCols)}` : '';
        const res = await sqlQuery(`UPDATE ${qTable} SET ${setParts.join(', ')} ${whereSql} ${retSql}`, params);
        return this.returnSelect ? this.formatResult(res.rows, null) : { data: null, error: null };
      }

      if (this.mode === 'delete') {
        const whereSql = this.buildWhere(params);
        const retSql = this.returnSelect ? `RETURNING ${parseSelectCols(this.selectCols)}` : '';
        const res = await sqlQuery(`DELETE FROM ${qTable} ${whereSql} ${retSql}`, params);
        return this.returnSelect ? this.formatResult(res.rows, null) : { data: null, error: null };
      }

      return { data: null, error: { message: 'Unsupported operation' } };
    } catch (err: any) {
      return { data: null, error: { message: err?.message || 'Database error', code: err?.code } };
    }
  }

  private formatResult(rows: any[], count: number | null): QueryResult {
    if (this.singleMode === 'single') {
      if (rows.length === 0) {
        return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count };
      }
      return { data: rows[0], error: null, count };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: rows[0] ?? null, error: null, count };
    }
    return { data: rows, error: null, count };
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

export function createNoopChannel() {
  const ch: any = {
    on() { return ch; },
    subscribe(cb?: (status: string) => void) {
      if (cb) setTimeout(() => cb('SUBSCRIBED'), 0);
      return ch;
    },
    async send() { return 'ok'; },
    async unsubscribe() { return 'ok'; },
  };
  return ch;
}

export function createNeonCompatClient(enforceUserId: string | null) {
  return {
    from(table: string) {
      return new NeonQueryBuilder(table, enforceUserId);
    },
    async rpc(fnName: string, args: Record<string, unknown> = {}): Promise<QueryResult> {
      try {
        if (!ALLOWED_RPCS.has(fnName)) {
          return { data: null, error: { message: `RPC not allowed: ${fnName}` } };
        }
        const entries = Object.entries(args);
        const params: unknown[] = [];
        const placeholders = entries.map(([k, v]) => {
          params.push(v);
          return `${assertIdent(k, 'arg')} => $${params.length}`;
        });
        const res = await sqlQuery(`SELECT * FROM "public".${assertIdent(fnName, 'function')}(${placeholders.join(', ')})`, params);
        return { data: res.rows, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'RPC error', code: err?.code } };
      }
    },
    channel(_name: string, _opts?: any) {
      return createNoopChannel();
    },
    removeChannel(_ch: any) {
      return Promise.resolve('ok');
    },
  };
}
