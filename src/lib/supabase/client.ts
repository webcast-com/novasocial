"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, isSupabaseConfigured } from "./config";

let browserClient: SupabaseClient | null = null;
let browserClientPromise: Promise<SupabaseClient> | null = null;

/**
 * Singleton browser client, loaded only when the first API or realtime caller
 * needs it. The site is static, so Supabase Auth owns the session in
 * localStorage and the SDK refreshes tokens automatically.
 *
 * The cached promise is important: bootstrap, feed reads and realtime effects
 * can all request the client during the same render. A failed import is
 * cleared so a later retry can recover from a transient network failure.
 */
export function getSupabaseBrowserClient(): Promise<SupabaseClient | null> {
  if (!isSupabaseConfigured) return Promise.resolve(null);
  if (browserClient) return Promise.resolve(browserClient);

  browserClientPromise ??= import("@supabase/supabase-js")
    .then(({ createClient }) => {
      browserClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: "vibepulse-auth",
        },
      });
      return browserClient;
    })
    .catch((error: unknown) => {
      browserClientPromise = null;
      throw error;
    });

  return browserClientPromise;
}

/** A usable email for Supabase Auth derived from the member's username. */
export function usernameToEmail(username: string): string {
  return `${username.toLowerCase()}@members.vibepulse.app`;
}
