// Public Supabase configuration.
//
// Safe to expose to the browser: the URL and the publishable key only identify
// the project, and Row Level Security (plus the SECURITY DEFINER `app_rpc`
// functions) decides what a visitor may read or write.
//
// The site is a static export, so these values are inlined at build time. The
// defaults below are the production project, which lets the GitHub Pages build
// work even before the repository variables are configured; anything set in the
// environment (including per-branch values) takes precedence.
export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  process.env.SUPABASE_URL ??
  "https://skppxomyemerpftfrhdi.supabase.co";

export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  "sb_publishable_QkIW6sW9pu6ehlyA2sOtLA_w1OOCFDn";

/** True when a Supabase project is configured for this deployment. */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

/** Storage bucket that holds member-uploaded images and videos. */
export const SUPABASE_UPLOAD_BUCKET = process.env.SUPABASE_UPLOAD_BUCKET ?? "uploads";
