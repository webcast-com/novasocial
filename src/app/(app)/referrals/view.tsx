"use client";

import ReferralHub from "@/components/ReferralHub";
import { useApp } from "@/lib/app-state";

export default function ReferralsView() {
  const { currentUser, handleReward, appendUser, addToast } = useApp();

  return (
    <ReferralHub
      currentUser={currentUser}
      onReward={handleReward}
      onUserCreated={appendUser}
      onShowToast={addToast}
    />
  );
}
