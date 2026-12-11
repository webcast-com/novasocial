"use client";

import ActivityTimeline from "@/components/ActivityTimeline";
import { useApp } from "@/lib/app-state";

export default function TimelineView() {
  const { currentUser, allUsers, handleReward, addToast } = useApp();

  return (
    <ActivityTimeline
      currentUser={currentUser}
      allUsers={allUsers}
      onReward={handleReward}
      onShowToast={addToast}
    />
  );
}
