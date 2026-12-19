import categorySnapshot from "../../../data/eporner-categories.json";
import type { EpornerCategory } from "./types";

interface CategorySnapshot {
  source: string;
  count: number;
  categories: EpornerCategory[];
}

const snapshot = categorySnapshot as CategorySnapshot;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validateCategorySnapshot(value: CategorySnapshot): EpornerCategory[] {
  if (!value || value.source !== "https://www.eporner.com/api/v2/categories/?format=json" || !Array.isArray(value.categories)) {
    throw new Error("Invalid Eporner category snapshot.");
  }
  const ids = new Set<number>();
  const slugs = new Set<string>();
  for (const category of value.categories) {
    if (!category || !Number.isInteger(category.id) || category.id < 0 || ids.has(category.id)) {
      throw new Error(`Invalid or duplicate Eporner category ID: ${category?.id ?? "(missing)"}`);
    }
    if (typeof category.name !== "string" || !category.name.trim()) {
      throw new Error(`Missing Eporner category name for ID ${category.id}.`);
    }
    if (typeof category.slug !== "string" || !slugPattern.test(category.slug) || slugs.has(category.slug)) {
      throw new Error(`Invalid or duplicate Eporner category slug: ${category.slug ?? "(missing)"}`);
    }
    try {
      if (new URL(category.url).protocol !== "https:") throw new Error();
    } catch {
      throw new Error(`Eporner category ${category.slug} needs an HTTPS source URL.`);
    }
    ids.add(category.id);
    slugs.add(category.slug);
  }
  if (value.count !== value.categories.length) {
    throw new Error(`Eporner category snapshot count (${value.count}) does not match its entries (${value.categories.length}).`);
  }
  return value.categories;
}

// Keep the raw capture intact for API fidelity, but never publish the
// provider's excluded teen category as a permanent route or sitemap entry.
const categories = validateCategorySnapshot(snapshot).filter((category) => !["teens", "teen"].includes(category.slug));

export function getEpornerCategories(): EpornerCategory[] {
  return categories;
}

export function getEpornerCategoryBySlug(slug: string): EpornerCategory | undefined {
  return categories.find((category) => category.slug === slug);
}

export function getEpornerCategoryByName(name: string): EpornerCategory | undefined {
  return categories.find((category) => category.name === name);
}

export function epornerCategoryPath(slug: string): string {
  return `/discover/external/category/${encodeURIComponent(slug)}/`;
}

/** Use permanent pages for known categories and retain query search as a fallback for new API categories. */
export function epornerCategoryHref(category: EpornerCategory): string {
  const known = getEpornerCategoryBySlug(category.slug) ?? getEpornerCategoryByName(category.name);
  return known ? epornerCategoryPath(known.slug) : `/discover/?q=${encodeURIComponent(category.name)}`;
}
