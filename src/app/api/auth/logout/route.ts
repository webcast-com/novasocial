import { NextRequest, NextResponse } from "next/server";
import { applyAuthCookies, createRouteClient } from "@/lib/supabase/server";
import { usesSupabaseAuth } from "@/lib/auth";
import { clearSessionCookie, destroySession, getSessionToken } from "@/lib/auth-local";

export async function POST(request: NextRequest) {
  try {
    if (usesSupabaseAuth) {
      const { supabase, jar } = createRouteClient(request);
      await supabase.auth.signOut();
      return applyAuthCookies(NextResponse.json({ success: true }), jar);
    }

    const token = getSessionToken(request);
    if (token) await destroySession(token);
  } catch (error) {
    console.error("Logout error:", error);
  }
  const response = NextResponse.json({ success: true });
  clearSessionCookie(response);
  return response;
}
