"use client";

import { useRouter } from "next/navigation";
import ReelsFeed from "@/components/ReelsFeed";
import { useApp } from "@/lib/app-state";

export default function ReelsView() {
  const { currentUser, addToast } = useApp();
  const router = useRouter();

  return (
    <ReelsFeed
      currentUser={currentUser}
      onShowToast={addToast}
      onOpenFeed={() => router.push("/")}
    />
  );
}
