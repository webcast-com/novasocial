import { searchVideos } from "./client";
import { KEYWORD_ROW_SIZE } from "./featured-keywords";
import { normalizeLiveVideos } from "./live-catalog";
import { unfitToFeature } from "./reel-keywords";
import type { EpornerVideo } from "./types";

/** The provider keeps a search reply good for five minutes. */
const FRESH_MS = 5 * 60 * 1000;
const rows = new Map<string, { at: number; videos: EpornerVideo[] }>();
/** The provider asks for one request at a time, so rows wait for each other. */
let queue: Promise<unknown> = Promise.resolve();

/** A row loaded in the last few minutes, so coming back to Discover shows it at once. */
export function cachedKeywordRow(keyword: string): EpornerVideo[] | null {
  const row = rows.get(keyword);
  return row && Date.now() - row.at < FRESH_MS ? row.videos : null;
}

/** The newest videos for a keyword. */
export function loadKeywordRow(keyword: string): Promise<EpornerVideo[]> {
  const request = queue.then(async () => {
    const cached = cachedKeywordRow(keyword);
    if (cached) return cached;
    const result = await searchVideos({
      query: keyword,
      order: "latest",
      // Low-quality uploads are often copies of one video, which would fill a short row.
      lq: 0,
      // Twice what the row shows: about one listing in four is left out below.
      per_page: KEYWORD_ROW_SIZE * 2,
      thumbsize: "medium",
      thumbs: "default",
      fields: ["categories", "quality"],
    });
    const videos = normalizeLiveVideos(result.videos.filter((video) => !unfitToFeature(video))).slice(0, KEYWORD_ROW_SIZE);
    rows.set(keyword, { at: Date.now(), videos });
    return videos;
  });
  queue = request.catch(() => undefined);
  return request;
}
