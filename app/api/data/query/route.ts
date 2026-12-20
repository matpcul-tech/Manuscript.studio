import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/neon/session';
import { createNeonCompatClient } from '@/lib/neon/compat';

const CLIENT_READ_TABLES = new Set(['subscriptions', 'generation_jobs']);

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = await verifySessionToken(token);
  if (!user) {
    return NextResponse.json({ data: null, error: { message: 'Unauthorized' } }, { status: 401 });
  }

  try {
    const body = await req.json();
    const table = String(body.table || '');
    if (!CLIENT_READ_TABLES.has(table)) {
      return NextResponse.json({ data: null, error: { message: 'Table not accessible from client' } }, { status: 403 });
    }

    const client = createNeonCompatClient(user.id);
    let q: any = client.from(table).select(typeof body.columns === 'string' ? body.columns : '*');

    if (Array.isArray(body.filters)) {
      for (const f of body.filters) {
        if (!f || typeof f.col !== 'string') continue;
        if (f.op === 'eq') q = q.eq(f.col, f.val);
        else if (f.op === 'neq') q = q.neq(f.col, f.val);
        else if (f.op === 'gt') q = q.gt(f.col, f.val);
        else if (f.op === 'gte') q = q.gte(f.col, f.val);
        else if (f.op === 'lt') q = q.lt(f.col, f.val);
        else if (f.op === 'lte') q = q.lte(f.col, f.val);
        else if (f.op === 'in' && Array.isArray(f.val)) q = q.in(f.col, f.val);
      }
    }
    if (body.orderBy && typeof body.orderBy.col === 'string') {
      q = q.order(body.orderBy.col, { ascending: body.orderBy.ascending !== false });
    }
    if (typeof body.limit === 'number' && Number.isFinite(body.limit)) {
      q = q.limit(Math.min(100, Math.max(1, body.limit)));
    }
    if (body.singleMode === 'single') q = q.single();
    else if (body.singleMode === 'maybeSingle') q = q.maybeSingle();

    const result = await q;
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ data: null, error: { message: err?.message || 'Query error' } }, { status: 500 });
  }
}
