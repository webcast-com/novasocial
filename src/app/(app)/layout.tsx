import React from "react";
import AppProvider from "@/lib/app-state";
import AppShell from "@/components/AppShell";
import { MotionProvider } from "@/components/motion";
import EpornerHomeSnapshot from "@/components/EpornerHomeSnapshot";
import { getStaticCatalog } from "@/lib/eporner/server-catalog";
import { STATIC_SORT_ORDERS } from "@/lib/eporner/static-routes";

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
  // Mirror the sitemap: only advertise sort routes whose snapshot has rows.
  const availableSorts = STATIC_SORT_ORDERS
    .filter((order) => (catalog.sorts[order.value]?.length ?? 0) > 0)
    .map((order) => ({ value: order.value, label: order.label }));
  return (
    <MotionProvider>
      <AppProvider>
        <AppShell homeSnapshot={<EpornerHomeSnapshot videos={catalog.homeListings} categories={catalog.categories} performers={catalog.performers} keywordPages={catalog.keywordPages} sorts={availableSorts} />}>{children}</AppShell>
      </AppProvider>
    </MotionProvider>
  );
}
