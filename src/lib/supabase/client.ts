"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, isSupabaseConfigured } from "./config";

let browserClient: SupabaseClient | null = null;

/**
 * Singleton browser client.
 *
 * The site is static, so Supabase Auth is the only session owner: tokens live in
 * localStorage and supabase-js refreshes them automatically. Requests made with
 * this client are executed as the `authenticated` (or `anon`) database role, so
 * Row Level Security and the SECURITY DEFINER RPCs are the entire trust boundary.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  browserClient ??= createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: "vibepulse-auth",
    },
  });
  return browserClient;
}

/** A usable email for Supabase Auth derived from the member's username. */
export function usernameToEmail(username: string): string {
  return `${username.toLowerCase()}@members.vibepulse.app`;
}
