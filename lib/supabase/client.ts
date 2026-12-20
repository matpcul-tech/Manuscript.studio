// Browser-safe client that talks exclusively to Next.js API routes.
// No database credentials or Postgres drivers are ever loaded in the browser.

type FilterSpec =
  | { op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte'; col: string; val: unknown }
  | { op: 'in'; col: string; val: unknown[] };

class BrowserQueryBuilder {
  private table: string;
  private columns = '*';
  private filters: FilterSpec[] = [];
  private orderBy: { col: string; ascending: boolean } | null = null;
  private limitVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(table: string) {
    this.table = table;
  }

  select(columns = '*') { this.columns = columns; return this; }
  eq(col: string, val: unknown) { this.filters.push({ op: 'eq', col, val }); return this; }
  neq(col: string, val: unknown) { this.filters.push({ op: 'neq', col, val }); return this; }
  gt(col: string, val: unknown) { this.filters.push({ op: 'gt', col, val }); return this; }
  gte(col: string, val: unknown) { this.filters.push({ op: 'gte', col, val }); return this; }
  lt(col: string, val: unknown) { this.filters.push({ op: 'lt', col, val }); return this; }
  lte(col: string, val: unknown) { this.filters.push({ op: 'lte', col, val }); return this; }
  in(col: string, val: unknown[]) { this.filters.push({ op: 'in', col, val }); return this; }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy = { col, ascending: opts?.ascending !== false };
    return this;
  }
  limit(n: number) { this.limitVal = n; return this; }
  single() { this.singleMode = 'single'; return this; }
  maybeSingle() { this.singleMode = 'maybeSingle'; return this; }

  async execute() {
    try {
      const res = await fetch('/api/data/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          table: this.table,
          columns: this.columns,
          filters: this.filters,
          orderBy: this.orderBy,
          limit: this.limitVal,
          singleMode: this.singleMode,
        }),
      });
      const json = await res.json();
      return { data: json.data ?? null, error: json.error ?? null };
    } catch (err: any) {
      return { data: null, error: { message: err?.message || 'Network error' } };
    }
  }

  then<TResult1 = { data: any; error: any }, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: any }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

function createNoopChannel() {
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

export function createClient() {
  return {
    from(table: string) {
      return new BrowserQueryBuilder(table);
    },
    channel(_name: string, _opts?: any) {
      return createNoopChannel();
    },
    removeChannel(_ch: any) {
      return Promise.resolve('ok');
    },
    auth: {
      async getUser() {
        try {
          const res = await fetch('/api/auth/me', { credentials: 'include' });
          const json = await res.json();
          return { data: { user: json.user ?? null }, error: null };
        } catch {
          return { data: { user: null }, error: null };
        }
      },
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email, password }),
        });
        const json = await res.json();
        if (!res.ok) return { data: { user: null }, error: { message: json.error || 'Sign in failed' } };
        return { data: { user: json.user }, error: null };
      },
      async signUp({ email, password }: { email: string; password: string; options?: any }) {
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email, password }),
        });
        const json = await res.json();
        if (!res.ok) return { data: { user: null, session: null }, error: { message: json.error || 'Sign up failed' } };
        return { data: { user: json.user, session: { user: json.user } }, error: null };
      },
      async signInWithOAuth({ provider, options }: { provider: string; options?: { redirectTo?: string } }) {
        if (provider !== 'google') {
          return { data: null, error: { message: `Provider ${provider} is not configured.` } };
        }
        const next = options?.redirectTo ? new URL(options.redirectTo, window.location.origin).searchParams.get('next') || '/app' : '/app';
        window.location.href = `/api/auth/google?next=${encodeURIComponent(next)}`;
        return { data: { provider }, error: null };
      },
      async signOut() {
        await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
        return { error: null };
      },
      async updateUser({ password }: { password?: string }) {
        const res = await fetch('/api/auth/update-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ password }),
        });
        const json = await res.json();
        if (!res.ok) return { data: { user: null }, error: { message: json.error || 'Update failed' } };
        return { data: { user: json.user }, error: null };
      },
      async resetPasswordForEmail(email: string, _opts?: any) {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const json = await res.json();
        if (!res.ok) return { data: null, error: { message: json.error || 'Reset failed' } };
        return { data: {}, error: null };
      },
    },
  };
}
