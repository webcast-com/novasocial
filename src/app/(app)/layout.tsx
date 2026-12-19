import React from "react";
import AppProvider from "@/lib/app-state";
import AppShell from "@/components/AppShell";
import EpornerHomeSnapshot from "@/components/EpornerHomeSnapshot";
import { getStaticCatalog } from "@/lib/eporner/server-catalog";

/**
 * Route group for the signed-in app experience. Pages inside `(app)` share
 * one provider (session, feed, realtime) and one shell (navbar, toasts,
 * footer); the group name does not appear in the URL, so `/`, `/reels`,
 * `/leaderboard` … are all real, linkable routes.
 *
 * `/join` and `/profile` stay outside the group — they are standalone
 * landing pages without the app chrome.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const catalog = getStaticCatalog();
  return (
    <AppProvider>
      <AppShell homeSnapshot={<EpornerHomeSnapshot videos={catalog.homeListings} categories={catalog.categories} />}>{children}</AppShell>
    </AppProvider>
  );
}
