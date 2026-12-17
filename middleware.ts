import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { supabaseKey, supabaseUrl } from '@/lib/supabase/config';

const PUBLICAS = ['/login', '/auth', '/api/cron', '/api/tiendanube/webhook', '/api/mcp', '/turnos', '/gift-card'];

export async function middleware(request: NextRequest) {
  // La ruta viaja como encabezado para que el layout sepa dónde está (rol "embalaje": solo esa sección).
  const seguir = () => {
    const headers = new Headers(request.headers);
    headers.set('x-ruta', request.nextUrl.pathname);
    return NextResponse.next({ request: { headers } });
  };
  let response = seguir();

  const supabase = createServerClient(supabaseUrl(), supabaseKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = seguir();
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // getClaims() renueva la sesión si venció y valida el token localmente (sin ir a Supabase en cada clic).
  const auth = supabase.auth as typeof supabase.auth & {
    getClaims?: () => Promise<{ data: { claims?: { sub?: string } } | null }>;
  };
  let user: unknown = null;
  if (typeof auth.getClaims === 'function') {
    const { data } = await auth.getClaims();
    const claims = data?.claims as { sub?: string } | undefined;
    user = claims?.sub ? claims : null;
  } else {
    user = (await supabase.auth.getUser()).data.user;
  }

  const path = request.nextUrl.pathname;
  const esPublica = PUBLICAS.some((p) => path === p || path.startsWith(p + '/'));

  if (!user && !esPublica) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return NextResponse.redirect(url);
  }
  if (user && path === '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    url.search = '';
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon|manifest.webmanifest|sw\\.js|apple-touch-icon|.*\\.(?:svg|png|jpg|jpeg|webp)$).*)'],
};
