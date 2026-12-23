import { getVideoStatus } from "./client";
import { getSavedVideos, removeSavedVideos, type SavedEpornerVideo } from "./saved-videos";

/**
 * The provider's terms: a removed video must leave this site within a day. The daily
 * build takes removed videos off the static pages; clips a visitor saved live only in
 * that visitor's browser, so they are checked here.
 */
const CHECKED_AT_KEY = "vibepulse:eporner:saved-checked-at";
const CHECK_EVERY_MS = 12 * 60 * 60 * 1000;

/** Drops removed clips from this browser's saved list. Resolves to the shorter list, or
 *  to null when nothing changed. Never rejects: a failed check only waits for the next. */
export async function dropRemovedSavedVideos(): Promise<SavedEpornerVideo[] | null> {
  try {
    const checkedAt = Number(window.localStorage.getItem(CHECKED_AT_KEY)) || 0;
    if (Math.abs(Date.now() - checkedAt) < CHECK_EVERY_MS) return null;
    const ids = getSavedVideos().map((video) => video.id);
    if (!ids.length) return null;
    const { videos } = await getVideoStatus(ids);
    window.localStorage.setItem(CHECKED_AT_KEY, String(Date.now()));
    // `unavailable` can come back, so only these two are final.
    const gone = videos.filter(({ status }) => status === "removed" || status === "unknown").map(({ id }) => id);
    return gone.length ? removeSavedVideos(gone) : null;
  } catch {
    return null;
  }
}
