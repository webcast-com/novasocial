import type { EpornerVideo } from "./types";

export type SavedEpornerVideo = Pick<
  EpornerVideo,
  "id" | "title" | "url" | "embed" | "added" | "length_min" | "views" | "rate" | "default_thumb"
>;

export const SAVED_VIDEOS_KEY = "vibepulse:eporner:saved-videos";
const MAX_SAVED_VIDEOS = 60;

export function getSavedVideos(): SavedEpornerVideo[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(SAVED_VIDEOS_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is SavedEpornerVideo =>
      item && typeof item.id === "string" && typeof item.title === "string" && typeof item.embed === "string"
    );
  } catch {
    return [];
  }
}

function storeSavedVideos(videos: SavedEpornerVideo[]): SavedEpornerVideo[] {
  try {
    window.localStorage.setItem(SAVED_VIDEOS_KEY, JSON.stringify(videos));
  } catch {
    // Storage may be disabled or full; callers still receive the updated in-memory list.
  }
  return videos;
}

/** Take listings off the saved list, for example once the provider has removed them. */
export function removeSavedVideos(ids: readonly string[]): SavedEpornerVideo[] {
  return storeSavedVideos(getSavedVideos().filter((video) => !ids.includes(video.id)));
}

export function toggleSavedVideo(video: EpornerVideo | SavedEpornerVideo): SavedEpornerVideo[] {
  const current = getSavedVideos();
  const exists = current.some((item) => item.id === video.id);
  const next = exists
    ? current.filter((item) => item.id !== video.id)
    : [
        {
          id: video.id,
          title: video.title,
          url: video.url,
          embed: video.embed,
          added: video.added,
          length_min: video.length_min,
          views: video.views,
          rate: video.rate,
          ...(video.default_thumb ? { default_thumb: video.default_thumb } : {}),
        },
        ...current,
      ].slice(0, MAX_SAVED_VIDEOS);

  return storeSavedVideos(next);
}
