// Public Supabase configuration. Safe to expose to the browser: the URL and the
// publishable key only identify the project, and Row Level Security decides what
// an anonymous or signed-in visitor may touch.
export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";

export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  "";

/** True when a Supabase project is configured for this deployment. */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

/** Storage bucket that holds member-uploaded images and videos. */
export const SUPABASE_UPLOAD_BUCKET = process.env.SUPABASE_UPLOAD_BUCKET ?? "uploads";

/** Cookies written by @supabase/ssr — refreshed in middleware and server routes. */
export const SUPABASE_COOKIE_CHUNK = "sb";
