export const SITE_NAME = "VibePulse";

const DEFAULT_SITE_URL = "https://nova.hyper.co.ke";

function normalizeBasePath(value: string | undefined): string {
  if (!value?.trim()) return "";
  const trimmed = value.trim();
  return `${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`.replace(/\/+$/, "");
}

/** Public deployment prefix used by both metadata and static finalization. */
export function getBasePath(): string {
  const explicit = normalizeBasePath(process.env.NEXT_PUBLIC_BASE_PATH);
  if (explicit) return explicit;
  try {
    return new URL(getSiteUrl()).pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

/**
 * Return the public site URL, including an optional GitHub Pages prefix.
 * NEXT_PUBLIC_SITE_URL may already include that prefix; do not add it twice.
 */
export function getSiteUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const basePath = normalizeBasePath(process.env.NEXT_PUBLIC_BASE_PATH);
  if (!basePath) return configured;
  try {
    const url = new URL(configured);
    url.search = "";
    url.hash = "";
    const configuredPath = url.pathname.replace(/\/+$/, "");
    if (configuredPath === basePath || configuredPath.endsWith(basePath)) {
      return url.toString().replace(/\/+$/, "");
    }
    url.pathname = `${configuredPath}${basePath}` || basePath;
    return url.toString().replace(/\/+$/, "");
  } catch {
    return configured.endsWith(basePath) ? configured : `${configured}${basePath}`;
  }
}

/** Append an internal route without discarding a site URL's path prefix. */
export function siteUrlForPath(routePath: string): string {
  const route = String(routePath ?? "");
  const withLeadingSlash = route.startsWith("/") ? route : `/${route}`;
  return `${getSiteUrl()}${withLeadingSlash || "/"}`;
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export function breadcrumbListJsonLd(items: BreadcrumbItem[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: siteUrlForPath(item.path),
    })),
  };
}
