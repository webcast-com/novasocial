"use client";

import { useRouter } from "next/navigation";
import LeaderboardView from "@/components/LeaderboardView";
import { useApp } from "@/lib/app-state";

export default function LeaderboardPageView() {
  const { currentUser, allUsers } = useApp();
  const router = useRouter();

  return (
    <LeaderboardView
      users={allUsers}
      currentUser={currentUser}
      onSelectUser={(user) => router.push(`/profile/?userId=${user.id}`)}
    />
  );
}
