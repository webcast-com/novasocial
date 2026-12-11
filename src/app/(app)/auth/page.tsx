import type { Metadata } from "next";
import AuthView from "./view";

// Sign-in form: reachable by URL, but not useful to search engines.
export const metadata: Metadata = {
  title: "Sign In",
  description: "Sign in to VibePulse to earn points, streaks and rewards.",
  robots: { index: false, follow: true },
};

export default function AuthPage() {
  return <AuthView />;
}
