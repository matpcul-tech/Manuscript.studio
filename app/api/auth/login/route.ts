import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { sqlQuery } from '@/lib/neon/db';
import { createSessionToken, SESSION_COOKIE_NAME, sessionCookieOptions } from '@/lib/neon/session';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
    }

    const { rows } = await sqlQuery<{
      id: string;
      email: string;
      encrypted_password: string | null;
      raw_user_meta_data: Record<string, unknown> | null;
      deleted_at: string | null;
    }>(
      'SELECT id, email, encrypted_password, raw_user_meta_data, deleted_at FROM auth.users WHERE lower(email) = $1 LIMIT 1',
      [email]
    );

    const user = rows[0];
    if (!user || user.deleted_at || !user.encrypted_password) {
      return NextResponse.json({ error: 'Invalid login credentials.' }, { status: 401 });
    }

    const valid = await bcrypt.compare(password, user.encrypted_password);
    if (!valid) {
      return NextResponse.json({ error: 'Invalid login credentials.' }, { status: 401 });
    }

    await sqlQuery('UPDATE auth.users SET last_sign_in_at = now(), updated_at = now() WHERE id = $1', [user.id]);

    const sessionUser = {
      id: user.id,
      email: user.email,
      user_metadata: user.raw_user_meta_data || {},
    };
    const token = await createSessionToken(sessionUser);
    const res = NextResponse.json({ user: sessionUser });
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
    return res;
  } catch (err: any) {
    console.error('[auth/login]', err?.message);
    return NextResponse.json({ error: 'Unable to sign in right now.' }, { status: 500 });
  }
}
