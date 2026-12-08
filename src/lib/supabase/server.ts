import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, isSupabaseConfigured } from "./config";

type CookieToSet = { name: string; value: string; options?: Record<string, unknown> };

/**
 * Supabase client for Server Components. The cookie store is read-only during a
 * render, so the client is created without write access; middleware refreshes
 * the session before the page renders.
 */
export async function createServerSupabase() {
  const cookieStore = await cookies();

  return createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component render — middleware handles refresh.
        }
      },
    },
  });
}

/**
 * Supabase client for Route Handlers.
 *
 * `signInWithPassword` / `signUp` / `signOut` rotate the auth cookies, so the
 * client records them in a jar and `applyAuthCookies` writes them onto the
 * response we actually return to the browser.
 */
export function createRouteClient(request: NextRequest) {
  const jar: CookieToSet[] = [];

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        for (const cookie of cookiesToSet) {
          jar.push(cookie);
          // Also keep the in-memory request cookies consistent for the next call.
          request.cookies.set(cookie.name, cookie.value);
        }
      },
    },
  });

  return { supabase, jar };
}

/** Copy any auth cookies set during the handler onto the outgoing response. */
export function applyAuthCookies(response: NextResponse, jar: CookieToSet[]) {
  for (const { name, value, options } of jar) {
    response.cookies.set({ name, value, ...(options as any) });
  }
  return response;
}

export { isSupabaseConfigured };

/**
 * Server-only admin client (secret key). Used for account provisioning from the
 * admin console — never import this from a Client Component, and never expose
 * the secret key to the browser.
 */
export function createAdminSupabase() {
  const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  return createClient(SUPABASE_URL, secret, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
