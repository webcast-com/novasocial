/** Topic chips rendered by the community stream filter bar. Kept in a shared
 *  module so the homepage SEO keywords mirror exactly what readers see on the
 *  page (see `src/app/(app)/page.tsx`). "All" is the reset state, not a topic,
 *  and is prepended at the call site. */
export const FEED_CATEGORIES = ["Ideas", "Show & Tell", "Announcements", "Tutorials", "General"] as const;
