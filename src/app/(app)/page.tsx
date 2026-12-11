"use client";

import React from "react";
import { motion } from "framer-motion";
import CommunityStream from "@/components/CommunityStream";
import { useApp } from "@/lib/app-state";
import { fadeInUp, stagger } from "@/components/ui/motion";
import { Users, Zap, Activity, Target } from "lucide-react";

/**
 * `/` — the community feed (the old default "stream" tab). The chrome lives
 * in AppShell; this view owns only what is unique to the feed page.
 */
export default function Home() {
  const { currentUser, allUsers, posts, isLive, fetchPosts, handleReward, addToast } = useApp();

  return (
    <>
      {/* Quick live stats strip — admin only. Members keep "Your Points"
          (which also lives in the header); the platform-wide counts and the
          realtime status are operator information. */}
      {currentUser?.role === "admin" && (
        <motion.div variants={stagger} initial="hidden" animate="visible" className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
          {[
            { label: "Active Members", value: allUsers.length, icon: Users, color: "from-indigo-500/20 to-indigo-600/10", border: "border-indigo-500/30", iconColor: "text-indigo-400" },
            { label: "Total Posts", value: posts.length, icon: Activity, color: "from-emerald-500/20 to-emerald-600/10", border: "border-emerald-500/30", iconColor: "text-emerald-400" },
            { label: "Your Points", value: currentUser?.totalPoints ?? 0, icon: Zap, color: "from-amber-500/20 to-orange-500/10", border: "border-amber-500/30", iconColor: "text-amber-400" },
            { label: "Live Status", value: isLive ? "Connected" : "Syncing", icon: Target, color: "from-rose-500/20 to-purple-500/10", border: "border-rose-500/30", iconColor: "text-rose-400" },
          ].map((stat) => (
            <motion.div key={stat.label} variants={fadeInUp} className={`glass rounded-2xl p-4 flex items-center gap-3 border ${stat.border} bg-gradient-to-br ${stat.color}`}>
              <div className={`w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center ${stat.iconColor}`}><stat.icon className="w-5 h-5" /></div>
              <div><div className="text-[11px] font-black uppercase tracking-wider text-slate-400">{stat.label}</div><div className="text-[18px] font-black text-white leading-tight">{typeof stat.value === "number" ? stat.value.toLocaleString() : stat.value}</div></div>
            </motion.div>
          ))}
        </motion.div>
      )}

      <CommunityStream
        currentUser={currentUser}
        posts={posts}
        onRefreshPosts={fetchPosts}
        onReward={handleReward}
        onShowToast={addToast}
      />
    </>
  );
}
