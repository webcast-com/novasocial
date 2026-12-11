"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import AuthGate from "@/components/AuthGate";
import { useApp } from "@/lib/app-state";

export default function AuthView() {
  const { currentUser, handleAuthenticated } = useApp();
  const router = useRouter();

  // Already signed in? The sign-in screen has nothing to show — go to the feed.
  useEffect(() => {
    if (currentUser) void router.replace("/");
  }, [currentUser, router]);

  if (currentUser) return null;

  return (
    <AuthGate
      onAuthenticated={(user) => {
        void handleAuthenticated(user).then(
          () => router.replace("/"),
          () => router.replace("/")
        );
      }}
    />
  );
}
