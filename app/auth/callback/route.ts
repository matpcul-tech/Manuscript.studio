import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { sqlQuery } from '@/lib/neon/db';
import { createSessionToken, SESSION_COOKIE_NAME, sessionCookieOptions } from '@/lib/neon/session';

export async function GET(req: NextRequest) {
  const { searchParams, origin } = new URL(req.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const stateCookie = req.cookies.get('ms_oauth_state')?.value;

  let expectedState = '';
  let next = '/app';
  if (stateCookie) {
    try {
      const parsed = JSON.parse(stateCookie);
      expectedState = parsed.state || '';
      if (typeof parsed.next === 'string' && parsed.next.startsWith('/')) {
        next = parsed.next;
      }
    } catch {}
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!code || !state || state !== expectedState || !clientId || !clientSecret) {
    return NextResponse.redirect(`${origin}/login?error=callback`);
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: `${origin}/auth/callback`,
        grant_type: 'authorization_code',
      }),
    });
    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.access_token) {
      return NextResponse.redirect(`${origin}/login?error=callback`);
    }

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const profile = await profileRes.json();
    const googleSub = String(profile.sub || '');
    const email = String(profile.email || '').trim().toLowerCase();
    if (!googleSub || !email) {
      return NextResponse.redirect(`${origin}/login?error=callback`);
    }

    // Match existing Google identity first, then existing email user (preserves UUIDs)
    const byIdent = await sqlQuery<{ id: string; email: string; raw_user_meta_data: Record<string, unknown> }>(
      `SELECT u.id, u.email, u.raw_user_meta_data
       FROM auth.identities i
       JOIN auth.users u ON u.id = i.user_id
       WHERE i.provider = 'google' AND i.provider_id = $1
       LIMIT 1`,
      [googleSub]
    );

    let user = byIdent.rows[0];
    if (!user) {
      const byEmail = await sqlQuery<{ id: string; email: string; raw_user_meta_data: Record<string, unknown> }>(
        'SELECT id, email, raw_user_meta_data FROM auth.users WHERE lower(email) = $1 LIMIT 1',
        [email]
      );
      if (byEmail.rows[0]) {
        user = byEmail.rows[0];
      } else {
        const newId = crypto.randomUUID();
        const meta = { email, full_name: profile.name || '', avatar_url: profile.picture || '' };
        await sqlQuery(
          `INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, confirmed_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
           VALUES ($1, 'authenticated', 'authenticated', $2, now(), now(), now(), '{"provider":"google","providers":["google"]}'::jsonb, $3::jsonb, now(), now())`,
          [newId, email, JSON.stringify(meta)]
        );
        await sqlQuery(
          `INSERT INTO public.subscriptions (user_id, plan, generation_count, generation_reset_date)
           VALUES ($1, 'free', 0, now()) ON CONFLICT (user_id) DO NOTHING`,
          [newId]
        );
        user = { id: newId, email, raw_user_meta_data: meta };
      }

      await sqlQuery(
        `INSERT INTO auth.identities (id, user_id, provider_id, provider, email, identity_data, last_sign_in_at, created_at, updated_at)
         VALUES ($1, $2, $3, 'google', $4, $5::jsonb, now(), now(), now())
         ON CONFLICT (provider, provider_id) DO UPDATE SET last_sign_in_at = now(), updated_at = now()`,
        [crypto.randomUUID(), user.id, googleSub, email, JSON.stringify(profile)]
      );
    }

    await sqlQuery('UPDATE auth.users SET last_sign_in_at = now(), updated_at = now() WHERE id = $1', [user.id]);

    const token = await createSessionToken({
      id: user.id,
      email: user.email,
      user_metadata: user.raw_user_meta_data || {},
    });
    const res = NextResponse.redirect(`${origin}${next}`);
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
    res.cookies.set('ms_oauth_state', '', { path: '/', maxAge: 0 });
    return res;
  } catch (err: any) {
    console.error('[auth/callback]', err?.message);
    return NextResponse.redirect(`${origin}/login?error=callback`);
  }
}
