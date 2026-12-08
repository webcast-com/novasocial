import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getTierForPoints } from "@/lib/gamification";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createRouteClient } from "@/lib/supabase/server";
import { getLocalSessionUser } from "@/lib/auth-local";
import type { SupabaseClient } from "@supabase/supabase-js";

// ---------------------------------------------------------------------------
// Identity
//
// Supabase Auth owns credentials, sessions and token rotation. The `users` table
// stays the application profile (points, tier, role, referral code) and links to
// an auth identity through `users.auth_user_id`.
//
// Legacy email/password rows (created before the Supabase migration) have no
// linked identity yet; they are claimed on the first successful Supabase login.
// ---------------------------------------------------------------------------

export type SessionUser = typeof users.$inferSelect;

/**
 * Which credential store this deployment uses.
 *
 *  - "supabase": Supabase Auth issues and rotates the session (production).
 *  - "local":    the built-in scrypt + opaque session cookie implementation.
 *
 * Local is only selected explicitly, or automatically when the project is not
 * configured, so an offline environment can still run the app.
 */
export const AUTH_MODE: "supabase" | "local" =
  process.env.AUTH_MODE === "local" || !isSupabaseConfigured ? "local" : "supabase";

export const usesSupabaseAuth = AUTH_MODE === "supabase";

export type AuthSession = {
  supabase: SupabaseClient;
  authUserId: string;
  /** Supabase auth email, if the identity has one. */
  email: string | null;
};

/**
 * Reads the Supabase session for a Route Handler request without refreshing
 * cookies (middleware already did that).
 */
export async function getAuthSession(request: NextRequest): Promise<AuthSession | null> {
  if (!usesSupabaseAuth) return null;
  const { supabase } = createRouteClient(request);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { supabase, authUserId: data.user.id, email: data.user.email ?? null };
}

/**
 * Resolve the authenticated application profile for the request.
 * Returns null when there is no signed-in Supabase user or no linked profile.
 */
export async function getSessionUser(request: NextRequest): Promise<SessionUser | null> {
  if (!usesSupabaseAuth) return getLocalSessionUser(request);

  const auth = await getAuthSession(request);
  if (!auth) return null;

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.authUserId, auth.authUserId))
    .limit(1);

  return rows[0] ?? null;
}

export function unauthorized(message = "You must be signed in to perform this action.") {
  return NextResponse.json({ success: false, error: message }, { status: 401 });
}

export function forbidden(message = "You do not have permission to perform this action.") {
  return NextResponse.json({ success: false, error: message }, { status: 403 });
}

/**
 * Returns the authenticated user, or a ready-to-return 401 NextResponse.
 * Usage: const auth = await requireUser(req); if (auth instanceof NextResponse) return auth;
 */
export async function requireUser(request: NextRequest): Promise<SessionUser | NextResponse> {
  const user = await getSessionUser(request);
  if (!user) return unauthorized();
  return user;
}

/**
 * Returns the authenticated admin user, or a ready-to-return 401/403 NextResponse.
 */
export async function requireAdmin(request: NextRequest): Promise<SessionUser | NextResponse> {
  const user = await getSessionUser(request);
  if (!user) return unauthorized();
  if (user.role !== "admin") return forbidden("Admin access required.");
  return user;
}

// ---------------------------------------------------------------------------
// Profile helpers
// ---------------------------------------------------------------------------

export function newReferralCode(username: string): string {
  const clean = username.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 10) || "PULSE";
  const suffix = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, "0");
  return `${clean}_REF_${suffix}`;
}

/**
 * Ports a pre-Supabase member row onto a Supabase identity. The password hash is
 * dropped: Supabase Auth is now the only credential store.
 */
export async function linkLegacyProfile(authUserId: string, username: string) {
  const rows = await db.select().from(users).where(eq(users.username, username)).limit(1);
  const legacy = rows[0];
  if (!legacy) return null;
  if (legacy.authUserId && legacy.authUserId !== authUserId) return null;

  const [updated] = await db
    .update(users)
    .set({ authUserId, passwordHash: null })
    .where(eq(users.id, legacy.id))
    .returning();

  return updated ?? null;
}

// ---------------------------------------------------------------------------
// Serialization — never leak credentials or auth links to clients.
// ---------------------------------------------------------------------------

export function toPublicUser<T extends Record<string, any>>(user: T) {
  if (!user) return user;
  const {
    passwordHash: _passwordHash,
    authUserId: _authUserId,
    ...rest
  } = user as any;
  let badges: string[] = [];
  if (typeof rest.equippedBadges === "string") {
    try {
      badges = JSON.parse(rest.equippedBadges || "[]");
    } catch {
      badges = [];
    }
  }
  return {
    ...rest,
    equippedBadges: Array.isArray(rest.equippedBadges) ? rest.equippedBadges : badges,
    tierInfo: getTierForPoints(rest.totalPoints ?? 0),
  };
}
