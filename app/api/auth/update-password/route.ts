import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { sqlQuery } from '@/lib/neon/db';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/neon/session';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const user = await verifySessionToken(token);
    if (!user) {
      return NextResponse.json({ error: 'You must be signed in to update your password.' }, { status: 401 });
    }
    const body = await req.json();
    const password = String(body.password || '');
    if (password.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters.' }, { status: 400 });
    }
    const hash = await bcrypt.hash(password, 10);
    await sqlQuery('UPDATE auth.users SET encrypted_password = $1, updated_at = now() WHERE id = $2', [hash, user.id]);
    return NextResponse.json({ user });
  } catch (err: any) {
    console.error('[auth/update-password]', err?.message);
    return NextResponse.json({ error: 'Could not update password.' }, { status: 500 });
  }
}
