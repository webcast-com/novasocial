"use client";

import QuestsAndStreaks from "@/components/QuestsAndStreaks";
import { useApp } from "@/lib/app-state";

export default function QuestsView() {
  const { currentUser, handleReward, addToast } = useApp();

  return (
    <QuestsAndStreaks currentUser={currentUser} onReward={handleReward} onShowToast={addToast} />
  );
}
