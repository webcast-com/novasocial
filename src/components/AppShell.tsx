"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "@/components/motion";
import Navbar from "@/components/Navbar";
import NotificationToast from "@/components/NotificationToast";
import BackgroundOrbs from "@/components/ui/BackgroundOrbs";
import { PostSkeleton } from "@/components/ui/Skeleton";
import { Sparkles, Zap, ArrowUpRight, Trophy, Target, Film, UserRound, FolderOpen } from "lucide-react";
import { useApp } from "@/lib/app-state";
import PublicRouteFallback, { PUBLIC_ROUTE_CONTENT } from "@/components/PublicRouteFallback";

/**
 * Persistent chrome for every route inside the `(app)` group: navbar, toasts,
 * the flash-event banner, the boot skeleton and the footer. The routed view
 * renders as `children` and swaps with a page transition, so navigation
 * between real pages keeps the feel of the old tab switching.
 */
function loadingHeading(pathname: string): string {
  const routeHeadings: Record<string, string> = {
    "/": "Community activity feed",
    "/analytics": "Platform activity analytics",
    "/auth": "Sign in to VibePulse",
    "/chat": "Community chat and direct messages",
    "/discover": "Discover videos",
    "/ideas": "Ideas hub and public roadmap",
    "/leaderboard": "Community leaderboard",
    "/live": "Live video and audio broadcasts",
    "/messages": "Private messages",
    "/quests": "Daily quests and activity streaks",
    "/reels": "Creator reels",
    "/referrals": "Referral and affiliate hub",
    "/rewards": "Community rewards store",
    "/rules": "Activity point rule engine",
    "/timeline": "Community activity timeline",
  };
  return routeHeadings[pathname] ?? "VibePulse community";
}

export default function AppShell({ children, homeSnapshot }: { children: React.ReactNode; homeSnapshot?: React.ReactNode }) {
  const { loading, currentUser, toasts, dismissToast, activeEvent, addToast, notificationSignal, isLive, handleLogout } =
    useApp();
  const pathname = usePathname();
  const isPublicDiscoverPage = pathname.startsWith("/discover");
  // The homepage is public too. In the static export, hiding its children
  // behind the client bootstrap leaves crawlers with only a loading skeleton.
  const isPublicPage = pathname === "/" || isPublicDiscoverPage;
  const normalizedPathname = (pathname || "/").replace(/\/+$/, "") || "/";
  const staticPublicContent = PUBLIC_ROUTE_CONTENT[normalizedPathname];

  return (
    <div className="min-h-screen text-slate-100 flex flex-col font-sans antialiased selection:bg-indigo-600 selection:text-white relative overflow-x-hidden">
      <BackgroundOrbs />
      <NotificationToast toasts={toasts} onDismiss={dismissToast} />

      <Navbar
        currentUser={currentUser}
        onLogout={handleLogout}
        onShowToast={(msg, pts, err) => addToast(msg, pts, err)}
        notificationSignal={notificationSignal}
        isLive={isLive}
      />

      <AnimatePresence>
        {activeEvent && (
          <motion.div
            initial={{ y: -40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -40, opacity: 0 }}
            className="relative z-20 bg-gradient-to-r from-amber-500 via-rose-500 to-purple-600 text-slate-950 shadow-[0_8px_32px_rgba(244,63,94,0.35)]"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-center gap-3 flex-wrap text-center">
              <motion.span animate={{ scale: [1, 1.05, 1] }} transition={{ repeat: Infinity, duration: 1.6 }} className="font-black text-xs sm:text-sm uppercase tracking-wider flex items-center gap-2">
                <Zap className="w-4 h-4 fill-current" /> {activeEvent.bannerText || activeEvent.title}
              </motion.span>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-950/85 text-amber-300 text-xs font-black border border-amber-300/20 shadow">
                {activeEvent.multiplier}X MULTIPLIER LIVE
              </span>
              {currentUser?.role === "admin" && (
                <Link href="/rules/" className="px-3 py-0.5 rounded-full bg-white/25 hover:bg-white/40 text-slate-950 text-xs font-black transition-all">Manage Event →</Link>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 relative z-10">
        {pathname === "/" && homeSnapshot}
        {loading && staticPublicContent ? (
          <PublicRouteFallback content={staticPublicContent} />
        ) : loading && !isPublicPage ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-8 py-10">
            <div className="flex flex-col items-center gap-4 py-12">
              <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 8, ease: "linear" }} className="w-20 h-20 rounded-[22px] bg-gradient-to-tr from-amber-500 via-rose-500 to-indigo-600 flex items-center justify-center shadow-[0_16px_40px_rgba(244,63,94,0.35)]">
                <Sparkles className="w-9 h-9 text-white" />
              </motion.div>
              <div className="text-center">
                <h1 className="text-xl font-black text-white tracking-tight">{loadingHeading(pathname)}</h1>
                <p className="text-sm text-slate-400 mt-1">Bootstrapping VibePulse — syncing realtime data and community activity</p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[0,1,2].map(i=>(
                <div key={i} className="glass rounded-3xl p-6">
                  <div className="w-24 h-3 bg-slate-800 rounded mb-4 animate-shimmer" />
                  <div className="w-20 h-8 bg-slate-800 rounded" />
                </div>
              ))}
            </div>
            <div className="space-y-5">
              {[0,1,2].map(i=><PostSkeleton key={i} />)}
            </div>
          </motion.div>
        ) : (
          // No exit animation: the router already shows the new page inside the old wrapper,
          // so keeping that one around would mount every page (and its player) twice.
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16,1,0.3,1] as any }}
          >
            {children}
          </motion.div>
        )}
      </main>

      <motion.footer
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.6 }}
        className="relative z-10 border-t border-slate-800/80 bg-slate-950/60 backdrop-blur-xl mt-16"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-500 via-rose-500 to-indigo-600 flex items-center justify-center text-white font-black">VP</div>
                <span className="font-black text-white">VibePulse</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-black uppercase">Live</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">Realtime gamified loyalty engine with age-gated video discovery. Next.js + Supabase (Postgres, Auth, Storage, Realtime). Earn points for every meaningful interaction.</p>
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Built with</span>
                <span className="text-xs">⚡ Next.js 16 • 🐘 Supabase • 🎨 Tailwind • 🔔 Realtime</span>
              </div>
            </div>
            {[
              {
                title: "Earn Points Instantly",
                icon: Zap,
                items: [
                  { l: "📄 Publish Post", r: "+50 pts", c: "text-amber-400" },
                  { l: "💬 Comment Reply", r: "+25 pts", c: "text-indigo-400" },
                  { l: "❤️ Reaction", r: "+10 pts", c: "text-rose-400" },
                  { l: "🚀 Share Link", r: "+30 pts", c: "text-emerald-400" },
                ]
              },
              {
                title: "Referrals & Quests",
                icon: Zap,
                items: [
                  { l: "🎁 Referral", r: "+200 pts", c: "text-amber-300 font-black" },
                  { l: "🔥 Daily Streak", r: "+15 pts", c: "text-orange-400" },
                  { l: "🎯 Quests", r: "+30-50 pts", c: "text-purple-400" },
                  { l: "🗨️ Group Chat", r: "capped", c: "text-blue-400" },
                ]
              },
              {
                title: "Live Platform",
                icon: Trophy,
                items: [
                  { l: "Notification Bell", r: "Realtime", c: "text-slate-300" },
                  { l: "Poll Bars", r: "Live Update", c: "text-slate-300" },
                  { l: "Flash Events", r: "2X • 3X", c: "text-rose-400" },
                  { l: "Presence", r: "Online pulse", c: "text-emerald-400" },
                ]
              }
            ].map((col)=>(
              <div key={col.title}>
                <h4 className="font-black text-white text-[13px] uppercase tracking-wider flex items-center gap-1.5 mb-3"><col.icon className="w-4 h-4 text-amber-400" />{col.title}</h4>
                <ul className="space-y-2 text-xs">
                  {col.items.map((it,i)=>(
                    <li key={i} className="flex items-center justify-between text-slate-400"><span>{it.l}</span><strong className={it.c}>{it.r}</strong></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-8 border-t border-slate-800/60 text-xs text-slate-500">
            <div>© {new Date().getFullYear()} VibePulse — Realtime Loyalty Engine • Posts • Quests • DMs • Videos • Analytics</div>
            <div className="flex flex-wrap items-center gap-5">
              <Link href="/discover/" className="text-indigo-300 hover:text-indigo-200 font-bold transition flex items-center gap-1">Discover <Film className="w-3 h-3" /></Link>
              <Link href="/discover/pornstars/" className="text-rose-300 hover:text-rose-200 font-bold transition flex items-center gap-1">Pornstars <UserRound className="w-3 h-3" /></Link>
              <Link href="/discover/external/browse/" className="text-emerald-300 hover:text-emerald-200 font-bold transition flex items-center gap-1">Browse all <FolderOpen className="w-3 h-3" /></Link>
              <Link href="/chat/" className="text-sky-300 hover:text-sky-200 font-bold transition flex items-center gap-1">Groups & DMs <ArrowUpRight className="w-3 h-3" /></Link>
              <Link href="/quests/" className="text-amber-300 hover:text-amber-200 font-bold transition flex items-center gap-1">Daily Quests <Target className="w-3 h-3" /></Link>
              <Link href="/leaderboard/" className="text-purple-300 hover:text-purple-200 font-bold transition flex items-center gap-1">Leaderboard <Trophy className="w-3 h-3" /></Link>
            </div>
          </div>
        </div>
      </motion.footer>
    </div>
  );
}
