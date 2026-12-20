import { Pool } from '@neondatabase/serverless';

let _pool: Pool | null = null;

export function getPool(): Pool {
  if (!_pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL environment variable is required.');
    }
    _pool = new Pool({ connectionString });
  }
  return _pool;
}

export async function sqlQuery<T = Record<string, any>>(
  text: string,
  params: unknown[] = []
): Promise<{ rows: T[]; rowCount: number }> {
  const pool = getPool();
  const res = await pool.query(text, params);
  return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
}
