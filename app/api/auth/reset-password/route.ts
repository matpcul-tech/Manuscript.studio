import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { sqlQuery } from '@/lib/neon/db';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ error: 'Email is required.' }, { status: 400 });
    }
    const { rows } = await sqlQuery<{ id: string }>('SELECT id FROM auth.users WHERE lower(email) = $1 LIMIT 1', [email]);
    if (rows[0]) {
      const token = crypto.randomBytes(32).toString('hex');
      await sqlQuery('UPDATE auth.users SET recovery_token = $1, recovery_sent_at = now(), updated_at = now() WHERE id = $2', [
        token,
        rows[0].id,
      ]);
      // If RESEND_API_KEY is configured, send reset link email.
      if (process.env.RESEND_API_KEY) {
        const origin = req.nextUrl.origin;
        const resetUrl = `${origin}/auth/set-password?token=${encodeURIComponent(token)}`;
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: process.env.EMAIL_FROM || 'Manuscript.studio <noreply@manuscript-studio-os.com>',
            to: [email],
            subject: 'Reset your Manuscript.studio password',
            html: `<p>Click the link below to set a new password:</p><p><a href="${resetUrl}">Reset Password</a></p>`,
          }),
        }).catch(() => {});
      }
    }
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[auth/reset-password]', err?.message);
    return NextResponse.json({ error: 'Unable to send reset request.' }, { status: 500 });
  }
}
