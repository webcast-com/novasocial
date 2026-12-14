"use client";

import Link from "next/link";
import AdminRuleEngine from "@/components/AdminRuleEngine";
import { useApp } from "@/lib/app-state";

export default function RulesView() {
  const { currentUser, addToast } = useApp();

  // The tab used to be admin-only in the nav; as a real URL it needs its own
  // guard too (the API still enforces the rules server-side).
  if (currentUser?.role !== "admin") {
    return (
      <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-12 text-center space-y-4">
        <div className="text-4xl">🔒</div>
        <h2 className="text-xl font-black text-white">Admins only</h2>
        <p className="mx-auto max-w-md text-sm text-slate-400">
          The rule engine manages platform-wide points, rewards and flash events.
          Ask an administrator if you need access.
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-sm font-black text-white transition-all"
        >
          Back to feed
        </Link>
      </div>
    );
  }

  return <AdminRuleEngine currentUser={currentUser} onShowToast={addToast} />;
}
