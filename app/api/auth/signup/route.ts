import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { sqlQuery } from '@/lib/neon/db';
import { createSessionToken, SESSION_COOKIE_NAME, sessionCookieOptions } from '@/lib/neon/session';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !email.includes('@')) {
      return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters.' }, { status: 400 });
    }

    const existing = await sqlQuery('SELECT id FROM auth.users WHERE lower(email) = $1 LIMIT 1', [email]);
    if (existing.rows.length > 0) {
      return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });
    }

    const userId = crypto.randomUUID();
    const identityId = crypto.randomUUID();
    const hash = await bcrypt.hash(password, 10);

    await sqlQuery(
      `INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, confirmed_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
       VALUES ($1, 'authenticated', 'authenticated', $2, $3, now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, $4::jsonb, now(), now())`,
      [userId, email, hash, JSON.stringify({ email, email_verified: true })]
    );

    await sqlQuery(
      `INSERT INTO auth.identities (id, user_id, provider_id, provider, email, identity_data, last_sign_in_at, created_at, updated_at)
       VALUES ($1, $2, $3, 'email', $4, $5::jsonb, now(), now(), now())`,
      [identityId, userId, userId, email, JSON.stringify({ sub: userId, email })]
    );

    await sqlQuery(
      `INSERT INTO public.subscriptions (user_id, plan, generation_count, generation_reset_date)
       VALUES ($1, 'free', 0, now())
       ON CONFLICT (user_id) DO NOTHING`,
      [userId]
    );

    const sessionUser = { id: userId, email, user_metadata: { email } };
    const token = await createSessionToken(sessionUser);
    const res = NextResponse.json({ user: sessionUser });
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
    return res;
  } catch (err: any) {
    console.error('[auth/signup]', err?.message);
    return NextResponse.json({ error: 'Unable to create account right now.' }, { status: 500 });
  }
}
