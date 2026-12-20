import { cookies } from 'next/headers';
import { createNeonCompatClient } from '@/lib/neon/compat';
import { SESSION_COOKIE_NAME, verifySessionToken, sessionCookieOptions } from '@/lib/neon/session';

export function createClient() {
  const cookieStore = cookies();

  async function getCurrentUser() {
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    return verifySessionToken(token);
  }

  return {
    from(table: string) {
      // Proxy builder that resolves the signed-in user before running the query
      // so every server-side user query enforces user_id = currentUser.id.
      const ops: Array<{ method: string; args: any[] }> = [];
      const proxy: any = new Proxy(
        {},
        {
          get(_target, prop: string) {
            if (prop === 'then') {
              return (onfulfilled: any, onrejected: any) => {
                return (async () => {
                  const user = await getCurrentUser();
                  if (!user) {
                    return { data: null, error: { message: 'Not authenticated' } };
                  }
                  const client = createNeonCompatClient(user.id);
                  let builder: any = client.from(table);
                  for (const op of ops) {
                    builder = builder[op.method](...op.args);
                  }
                  return builder.execute();
                })().then(onfulfilled, onrejected);
              };
            }
            return (...args: any[]) => {
              ops.push({ method: prop, args });
              return proxy;
            };
          },
        }
      );
      return proxy;
    },
    async rpc(fnName: string, args: Record<string, unknown> = {}) {
      const user = await getCurrentUser();
      if (!user) return { data: null, error: { message: 'Not authenticated' } };
      return createNeonCompatClient(user.id).rpc(fnName, args);
    },
    auth: {
      async getUser() {
        const user = await getCurrentUser();
        return { data: { user }, error: null };
      },
      async signOut() {
        try {
          cookieStore.set(SESSION_COOKIE_NAME, '', sessionCookieOptions(0));
        } catch {
          // Called from a Server Component where setting cookies is not allowed
        }
        return { error: null };
      },
      async exchangeCodeForSession(_code: string) {
        return { data: { user: null, session: null }, error: { message: 'Use /api/auth/google callback flow' } };
      },
    },
  };
}
