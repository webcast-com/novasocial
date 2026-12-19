const DEFAULT_SITE_URL = "https://nova.hyper.co.ke";

export function normalizeBasePath(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const trimmed = value.trim();
  return `${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`.replace(/\/+$/, "");
}

function configuredUrl(env) {
  return String(env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
}

/**
 * Return the public origin plus any deployment prefix. NEXT_PUBLIC_SITE_URL
 * may already contain the prefix; an explicit NEXT_PUBLIC_BASE_PATH is also
 * supported for builds which keep the site URL at the origin root.
 */
export function getSiteUrl(env = process.env) {
  const configured = configuredUrl(env);
  const basePath = normalizeBasePath(env.NEXT_PUBLIC_BASE_PATH);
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

export function getBasePath(env = process.env) {
  const explicit = normalizeBasePath(env.NEXT_PUBLIC_BASE_PATH);
  if (explicit) return explicit;
  try {
    return new URL(getSiteUrl(env)).pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function absoluteUrl(routePath, env = process.env) {
  const route = String(routePath ?? "");
  const withLeadingSlash = route.startsWith("/") ? route : `/${route}`;
  return `${getSiteUrl(env)}${withLeadingSlash || "/"}`;
}

export function internalHref(routePath, env = process.env) {
  const route = String(routePath ?? "");
  const withLeadingSlash = route.startsWith("/") ? route : `/${route}`;
  return `${getBasePath(env)}${withLeadingSlash || "/"}`;
}
