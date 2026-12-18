import { getSiteUrl } from "@/lib/seo/jsonld";

export function siteUrlForPath(path: string): string {
  return new URL(path, `${getSiteUrl()}/`).toString();
}

/** Hreflang hints for the single English-language edition and its default fallback. */
export function languageAlternates(path: string): Record<string, string> {
  const url = siteUrlForPath(path);
  return { en: url, "x-default": url };
}

/** Keep branded search titles within the common 50–60 character guidance. */
export function brandedSeoTitle(topic: string, suffix: string, fallback: string): string {
  const brandSuffix = ` | ${suffix}`;
  let cleanTopic = topic.replace(/\s+/g, " ").trim();
  let title = `${cleanTopic}${brandSuffix}`;
  if (title.length < 50) title = fallback;
  if (title.length > 60) {
    cleanTopic = cleanTopic.slice(0, Math.max(1, 60 - brandSuffix.length)).trimEnd();
    title = `${cleanTopic}${brandSuffix}`;
  }
  return title;
}
