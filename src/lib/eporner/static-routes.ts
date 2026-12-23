import type { EpornerSearchOrder } from "./types";

const VIDEO_ID = /^[A-Za-z0-9]{11}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const STATIC_SORT_ORDERS: Array<{ value: EpornerSearchOrder; label: string }> = [
  { value: "latest", label: "Latest" },
  { value: "longest", label: "Longest" },
  { value: "shortest", label: "Shortest" },
  { value: "top-rated", label: "Top rated" },
  { value: "most-popular", label: "Most popular" },
  { value: "top-weekly", label: "Top this week" },
  { value: "top-monthly", label: "Top this month" },
];

export function externalVideoPath(id: string): string {
  const value = String(id ?? "");
  return VIDEO_ID.test(value) ? `/discover/external/video/${encodeURIComponent(value)}/` : "";
}

export function legacyVideoPath(id: string): string {
  const value = String(id ?? "");
  return VIDEO_ID.test(value) ? `/discover/video/?id=${encodeURIComponent(value)}` : "";
}

export function externalCategoryPath(slug: string, page = 1): string {
  const value = String(slug ?? "");
  if (!SLUG.test(value) || !Number.isInteger(page) || page < 1) return "";
  const base = `/discover/external/category/${encodeURIComponent(value)}/`;
  return page > 1 ? `${base}page/${page}/` : base;
}

export function keywordPath(slug: string): string {
  const value = String(slug ?? "");
  return SLUG.test(value) ? `/discover/external/keyword/${encodeURIComponent(value)}/` : "";
}

export function browsePath(slug = ""): string {
  if (!slug) return "/discover/external/browse/";
  const value = String(slug);
  return SLUG.test(value) ? `/discover/external/browse/${encodeURIComponent(value)}/` : "";
}

export function sortPath(order: EpornerSearchOrder): string {
  const value = String(order ?? "");
  return STATIC_SORT_ORDERS.some((item) => item.value === value)
    ? `/discover/external/videos/${encodeURIComponent(value)}/`
    : "";
}
