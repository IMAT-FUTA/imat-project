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
  // /portal/analytics is public (campus stats are the project's proof of
  // work) — carved out of the portal gate below. Every other /portal
  // route, including the /portal landing page, stays login-gated exactly
  // as before, as does /dashboard/*.
  const isPortalAnalyticsRoute =
    request.nextUrl.pathname === '/portal/analytics' ||
    request.nextUrl.pathname.startsWith('/portal/analytics/')
  const isPortalRoute =
    request.nextUrl.pathname.startsWith('/portal') && !isPortalAnalyticsRoute

  if (!isDashboardRoute && !isPortalRoute) {
    return response
  }

  if (!hasSupabaseAuthCookie) {
    const loginUrl = new URL('/login', request.url)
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
