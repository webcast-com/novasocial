"use client";

import { createBrowserClient } from "@supabase/ssr";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, isSupabaseConfigured } from "./config";

let browserClient: ReturnType<typeof createBrowserClient> | null = null;

/**
 * Singleton browser client. Auth tokens live in cookies written by
 * @supabase/ssr so the server can read the same session.
 */
export function getSupabaseBrowserClient() {
  if (!isSupabaseConfigured) return null;
  browserClient ??= createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  return browserClient;
}

/** A usable email for Supabase Auth derived from the member's username. */
export function usernameToEmail(username: string): string {
  return `${username.toLowerCase()}@members.vibepulse.app`;
}
