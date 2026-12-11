"use client";

import CommunityChat from "@/components/CommunityChat";
import { useApp } from "@/lib/app-state";

export default function ChatView() {
  const { currentUser, allUsers, handleReward, addToast } = useApp();

  return (
    <CommunityChat
      currentUser={currentUser}
      allUsers={allUsers}
      onReward={handleReward}
      onShowToast={addToast}
    />
  );
}
