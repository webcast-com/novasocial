"use client";

import IdeasHub from "@/components/IdeasHub";
import { useApp } from "@/lib/app-state";

export default function IdeasView() {
  const { currentUser, ideaSignal, handleReward, addToast } = useApp();

  return (
    <IdeasHub
      currentUser={currentUser}
      refreshSignal={ideaSignal}
      onReward={handleReward}
      onShowToast={addToast}
    />
  );
}
