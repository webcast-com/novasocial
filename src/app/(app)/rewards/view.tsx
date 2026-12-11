"use client";

import RewardsStore from "@/components/RewardsStore";
import { useApp } from "@/lib/app-state";

export default function RewardsView() {
  const { currentUser, fetchUsers, addToast } = useApp();

  return (
    <RewardsStore
      currentUser={currentUser}
      onRefreshUser={() => {
        if (currentUser) void fetchUsers(currentUser.id);
      }}
      onShowToast={addToast}
    />
  );
}
