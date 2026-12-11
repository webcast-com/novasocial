"use client";

import PrivateMessages from "@/components/PrivateMessages";
import { useApp } from "@/lib/app-state";

export default function MessagesView() {
  const { currentUser, allUsers, addToast } = useApp();

  return (
    <PrivateMessages currentUser={currentUser} allUsers={allUsers} onShowToast={addToast} />
  );
}
