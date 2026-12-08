import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { applyAuthCookies, createRouteClient } from "@/lib/supabase/server";
import { linkLegacyProfile, toPublicUser, usesSupabaseAuth } from "@/lib/auth";
import { createSession, setSessionCookie, verifyPassword } from "@/lib/auth-local";
import { getClientIp, hitRateLimit, rateLimitResponse } from "@/lib/ratelimit";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    const limit = hitRateLimit(`login:${getClientIp(request)}:${username}`, 10, 5 * 60 * 1000);
    if (!limit.allowed) return rateLimitResponse(limit);

    if (!username || !password) {
      return NextResponse.json(
        { success: false, error: "Username and password are required." },
        { status: 400 }
      );
    }

    // ---------------------------------------------------------------------
    // Local credentials (offline development; AUTH_MODE=local)
    // ---------------------------------------------------------------------
    if (!usesSupabaseAuth) {
      const rows = await db.select().from(users).where(eq(users.username, username)).limit(1);
      const user = rows[0] ?? null;
      const ok = user ? await verifyPassword(password, user.passwordHash) : false;

      if (!ok || !user) {
        // Generic message — do not reveal whether the username exists.
        return NextResponse.json(
          { success: false, error: "Invalid username or password." },
          { status: 401 }
        );
      }

      const { token, expiresAt } = await createSession(user.id);
      const response = NextResponse.json({ success: true, user: toPublicUser(user), authMode: "local" });
      setSessionCookie(response, token, expiresAt);
      return response;
    }

    // ---------------------------------------------------------------------
    // Supabase Auth
    // ---------------------------------------------------------------------
    // Members sign in with a username; Supabase Auth needs the email form.
    const email = `${username}@members.vibepulse.app`;

    const { supabase, jar } = createRouteClient(request);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.user) {
      return NextResponse.json(
        { success: false, error: "Invalid username or password." },
        { status: 401 }
      );
    }

    const authUserId = data.user.id;
    const rows = await db.select().from(users).where(eq(users.authUserId, authUserId)).limit(1);
    let user: typeof users.$inferSelect | null = rows[0] ?? null;

    // First Supabase sign-in for an account created before the migration.
    if (!user) user = await linkLegacyProfile(authUserId, username);

    if (!user) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { success: false, error: "No member profile is linked to this account. Please register." },
        { status: 403 }
      );
    }

    return applyAuthCookies(
      NextResponse.json({ success: true, user: toPublicUser(user), authMode: "supabase" }),
      jar
    );
  } catch (error: any) {
    console.error("Login error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || String(error) },
      { status: 500 }
    );
  }
}
