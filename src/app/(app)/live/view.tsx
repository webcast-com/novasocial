"use client";

import LiveBroadcast from "@/components/LiveBroadcast";
import { useApp } from "@/lib/app-state";

export default function LiveView() {
  const { currentUser, addToast } = useApp();

  return <LiveBroadcast currentUser={currentUser} onShowToast={addToast} />;
}
