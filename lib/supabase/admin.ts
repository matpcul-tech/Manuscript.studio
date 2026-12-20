import { createNeonCompatClient } from '@/lib/neon/compat';
import { sqlQuery } from '@/lib/neon/db';

// Server-only Neon admin client (bypasses per-user scoping for Inngest jobs,
// Stripe webhooks, generation limit checks, and account deletion).
export function createAdminClient() {
  const base = createNeonCompatClient(null);
  return {
    ...base,
    auth: {
      admin: {
        async deleteUser(userId: string) {
          try {
            await sqlQuery('DELETE FROM auth.users WHERE id = $1', [userId]);
            return { data: { user: null }, error: null };
          } catch (err: any) {
            return { data: { user: null }, error: { message: err?.message || 'Failed to delete user' } };
          }
        },
      },
    },
  };
}
