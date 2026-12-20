import { NextResponse, type NextRequest } from 'next/server';
import { isStoreRequest, STORE_COOKIE } from '@/lib/storeBuildShared';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/neon/session';

export async function middleware(request: NextRequest) {
  const response = NextResponse.next({ request });
  const path = request.nextUrl.pathname;
  const store = isStoreRequest(request.headers.get('user-agent'), request.cookies.get(STORE_COOKIE)?.value);

  // Store build mode: no pricing page, landing page, or billing inside the native app.
  if (store && (path === '/' || path.startsWith('/billing'))) {
    const url = request.nextUrl.clone();
    url.pathname = '/app';
    url.search = '';
    const res = NextResponse.redirect(url);
    res.cookies.set(STORE_COOKIE, '1', { path: '/', sameSite: 'lax', secure: true });
    return res;
  }
  if (store && path.startsWith('/api/stripe/') && !path.startsWith('/api/stripe/webhook')) {
    return NextResponse.json({ error: 'Purchases are not available in the app.' }, { status: 403 });
  }

  // Skip auth callback route
  if (path.startsWith('/auth/callback')) {
    return response;
  }

  // Protect /app routes using signed Neon session cookie
  if (path.startsWith('/app')) {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    const user = await verifySessionToken(token);
    if (!user) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      return NextResponse.redirect(url);
    }
  }

  if (store && request.cookies.get(STORE_COOKIE)?.value !== '1') {
    response.cookies.set(STORE_COOKIE, '1', { path: '/', sameSite: 'lax', secure: true });
  }
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
