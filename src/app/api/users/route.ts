import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { newReferralCode, requireAdmin, toPublicUser, usesSupabaseAuth } from "@/lib/auth";
import { hashPassword } from "@/lib/auth-local";
import { createAdminSupabase } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const roleFilter = searchParams.get("role");

    let userList;
    if (roleFilter) {
      userList = await db.select().from(users).where(eq(users.role, roleFilter)).orderBy(desc(users.totalPoints));
    } else {
      userList = await db.select().from(users).orderBy(desc(users.totalPoints));
    }

    // Enhance with exact tier info + parsed showcase badges (password hashes stripped)
    const enhancedUsers = userList.map((user, idx) => ({
      ...toPublicUser(user),
      rank: idx + 1,
    }));

    return NextResponse.json({ success: true, users: enhancedUsers });
  } catch (error) {
    console.error("Fetch users error:", error);
    return NextResponse.json({ success: false, error: String(error) }, { status: 500 });
  }
}

/**
 * Admin-only manual account creation. Public self-service signups (including
 * passwords and referral attribution) go through /api/auth/register.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if (auth instanceof NextResponse) return auth;

    const body = await request.json();
    const { name, username, avatarUrl, bio, role, password } = body;

    if (!name || !username) {
      return NextResponse.json({ success: false, error: "Name and username are required." }, { status: 400 });
    }

    const newAvatar = avatarUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(username)}`;
    const normalizedUsername = String(username).toLowerCase().trim();
    // Admin-created accounts get a default password unless one is supplied.
    const chosenPassword =
      typeof password === "string" && password.length >= 8 ? password : "Welcome123!";

    // Supabase Auth owns credentials: provision the identity, then link the profile.
    let authUserId: string | null = null;
    let passwordHash: string | null = null;

    if (usesSupabaseAuth) {
      const admin = createAdminSupabase();
      if (!admin) {
        return NextResponse.json(
          { success: false, error: "SUPABASE_SECRET_KEY is required to provision accounts." },
          { status: 500 }
        );
      }
      const { data: created, error: authError } = await admin.auth.admin.createUser({
        email: `${normalizedUsername}@members.vibepulse.app`,
        password: chosenPassword,
        email_confirm: true,
        user_metadata: { username: normalizedUsername, name },
      });
      if (authError || !created.user) {
        return NextResponse.json(
          { success: false, error: authError?.message || "Could not create the auth identity." },
          { status: 400 }
        );
      }
      authUserId = created.user.id;
    } else {
      passwordHash = await hashPassword(chosenPassword);
    }

    const inserted = await db.insert(users).values({
      name,
      username: normalizedUsername,
      authUserId,
      passwordHash,
      avatarUrl: newAvatar,
      role: role === "admin" ? "admin" : "user",
      referralCode: newReferralCode(username),
      bio: bio || "Excited to earn points and engage with the community!",
      totalPoints: 0,
      currentLevel: "Novice",
    }).returning();

    return NextResponse.json({
      success: true,
      user: toPublicUser(inserted[0]),
    });
  } catch (error: any) {
    console.error("Create user error:", error);
    return NextResponse.json({ success: false, error: error?.message || String(error) }, { status: 500 });
  }
}
