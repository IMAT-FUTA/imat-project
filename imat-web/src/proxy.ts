import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  const response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const hasSupabaseAuthCookie = request.cookies
    .getAll()
    .some((cookie) => /^sb-.*-auth-token(?:\.\d+)?$/i.test(cookie.name))

  const isDashboardRoute = request.nextUrl.pathname.startsWith('/dashboard')
  // /portal is public (the landing only links to public views, and its
  // counts are public stats), as is /portal/analytics (campus stats are
  // the project's proof of work). Any other /portal route stays
  // login-gated exactly as before, as does /dashboard/*.
  const isPortalPublicRoute =
    request.nextUrl.pathname === '/portal' ||
    request.nextUrl.pathname === '/portal/analytics' ||
    request.nextUrl.pathname.startsWith('/portal/analytics/')
  const isPortalRoute =
    request.nextUrl.pathname.startsWith('/portal') && !isPortalPublicRoute

  if (!isDashboardRoute && !isPortalRoute) {
    return response
  }

  if (!hasSupabaseAuthCookie) {
    // Remember where the user was going: the login page sends them back
    // there after sign-in instead of always dumping them on dashboard
    // home. The destination is the app's own path, so echoing it back
    // is safe — the login page still validates it (single leading "/",
    // never "//" or "/login") before using it.
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set(
      "next",
      `${request.nextUrl.pathname}${request.nextUrl.search}`
    );
    return NextResponse.redirect(loginUrl)
  }

  // The browser client owns the final session check inside protected layouts.
  // Avoid a server-side Supabase verification here because local/dev fetches can
  // fail or return a transient null user while the browser session is valid.
  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * Feel free to modify this pattern to include more paths.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
