import catalog from "../../../data/discover-videos.json";

export interface DiscoverVideo {
  slug: string;
  title: string;
  description: string;
  categories: string[];
  thumbnailUrl: string;
  sourceUrl: string;
  sourceName: string;
  playerUrl?: string;
  publishedAt: string;
  durationSeconds?: number;
  tags: string[];
}

interface CatalogFile {
  videos: DiscoverVideo[];
}

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const catalogFile = catalog as CatalogFile;

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function validateCatalog(file: CatalogFile): DiscoverVideo[] {
  if (!file || !Array.isArray(file.videos)) {
    throw new Error("data/discover-videos.json must contain a videos array.");
  }
  const seen = new Set<string>();
  for (const video of file.videos) {
    if (!video || !slugPattern.test(video.slug) || seen.has(video.slug)) {
      throw new Error(`Invalid or duplicate curated video slug: ${video?.slug ?? "(missing)"}`);
    }
    seen.add(video.slug);
    if (!video.title?.trim() || video.title.length > 100) throw new Error(`Video ${video.slug} needs a title (max 100 characters).`);
    if (!video.description?.trim() || video.description.length > 500) throw new Error(`Video ${video.slug} needs a description (max 500 characters).`);
    if (!video.categories?.length || video.categories.some((category) => !category.trim())) {
      throw new Error(`Video ${video.slug} needs at least one non-empty category.`);
    }
    if (!isHttpsUrl(video.thumbnailUrl) || !isHttpsUrl(video.sourceUrl)) {
      throw new Error(`Video ${video.slug} needs HTTPS thumbnailUrl and sourceUrl values.`);
    }
    if (video.playerUrl && !isHttpsUrl(video.playerUrl)) throw new Error(`Video ${video.slug} playerUrl must use HTTPS.`);
    if (!video.sourceName?.trim()) throw new Error(`Video ${video.slug} needs a sourceName attribution.`);
    if (!Number.isFinite(Date.parse(video.publishedAt))) throw new Error(`Video ${video.slug} has an invalid publishedAt date.`);
    if (video.durationSeconds !== undefined && (!Number.isInteger(video.durationSeconds) || video.durationSeconds <= 0)) {
      throw new Error(`Video ${video.slug} durationSeconds must be a positive integer.`);
    }
    if (!Array.isArray(video.tags) || video.tags.some((tag) => typeof tag !== "string" || !tag.trim())) {
      throw new Error(`Video ${video.slug} tags must be an array of non-empty strings.`);
    }
  }
  return file.videos;
}

const videos = validateCatalog(catalogFile);

export function getDiscoverVideos(): DiscoverVideo[] {
  return videos;
}

export function getDiscoverVideo(slug: string): DiscoverVideo | undefined {
  return videos.find((video) => video.slug === slug);
}

export function slugifyCategory(category: string): string {
  return category
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export interface DiscoverCategory {
  slug: string;
  name: string;
  videos: DiscoverVideo[];
}

export function getDiscoverCategories(): DiscoverCategory[] {
  const categories = new Map<string, DiscoverCategory>();
  for (const video of videos) {
    for (const name of video.categories) {
      const slug = slugifyCategory(name);
      if (!slug) continue;
      const category = categories.get(slug) ?? { slug, name, videos: [] };
      if (!category.videos.some((item) => item.slug === video.slug)) category.videos.push(video);
      categories.set(slug, category);
    }
  }
  return [...categories.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function getDiscoverCategory(slug: string): DiscoverCategory | undefined {
  return getDiscoverCategories().find((category) => category.slug === slug);
}
