import performerSnapshot from "../../../data/eporner-performers.json";
import type { EpornerPornstar } from "./types";

interface PerformerSnapshot {
  source: string;
  capturedAt: string;
  pages: number[];
  perPage: number;
  count: number;
  performers: EpornerPornstar[];
}

export type PerformerProfileRecord = Pick<EpornerPornstar, "id" | "name" | "url"> &
  Partial<Pick<EpornerPornstar, "gender" | "videos" | "photos">>;

const snapshot = performerSnapshot as PerformerSnapshot;

function validatePerformerSnapshot(value: PerformerSnapshot): EpornerPornstar[] {
  if (
    !value ||
    value.source !== "https://www.eporner.com/api/v2/pornstars/?format=json" ||
    typeof value.capturedAt !== "string" ||
    !Number.isFinite(Date.parse(value.capturedAt)) ||
    !Array.isArray(value.pages) ||
    !value.pages.every((page) => Number.isInteger(page) && page > 0) ||
    !Number.isInteger(value.perPage) ||
    value.perPage <= 0 ||
    !Array.isArray(value.performers)
  ) {
    throw new Error("Invalid Eporner performer snapshot metadata.");
  }
  if (value.count !== value.performers.length || value.count === 0) {
    throw new Error(`Eporner performer snapshot count (${value.count}) does not match its entries (${value.performers.length}).`);
  }

  const ids = new Set<number>();
  for (const performer of value.performers) {
    if (!performer || !Number.isInteger(performer.id) || performer.id <= 0 || ids.has(performer.id)) {
      throw new Error(`Invalid or duplicate Eporner performer ID: ${performer?.id ?? "(missing)"}`);
    }
    if (typeof performer.name !== "string" || !performer.name.trim()) {
      throw new Error(`Missing Eporner performer name for ID ${performer.id}.`);
    }
    if (performer.gender !== "female" && performer.gender !== "male") {
      throw new Error(`Invalid Eporner performer gender for ID ${performer.id}.`);
    }
    if (!Number.isInteger(performer.videos) || performer.videos < 0 || !Number.isInteger(performer.photos) || performer.photos < 0) {
      throw new Error(`Invalid Eporner performer counts for ID ${performer.id}.`);
    }
    try {
      const source = new URL(performer.url);
      if (
        source.protocol !== "https:" ||
        (source.hostname !== "eporner.com" && !source.hostname.endsWith(".eporner.com")) ||
        !source.pathname.startsWith("/pornstar/")
      ) throw new Error();
    } catch {
      throw new Error(`Eporner performer ${performer.id} needs a valid HTTPS source URL.`);
    }
    ids.add(performer.id);
  }
  return value.performers;
}

const performers = validatePerformerSnapshot(snapshot);

export function getEpornerPerformers(): EpornerPornstar[] {
  return performers;
}

export function getEpornerPerformerById(id: number | string): EpornerPornstar | undefined {
  const numericId = typeof id === "number" ? id : Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) return undefined;
  return performers.find((performer) => performer.id === numericId);
}

export function epornerPerformerPath(id: number | string): string {
  return `/discover/pornstars/profile/${encodeURIComponent(String(id))}/`;
}

/**
 * Use a permanent page for performers in the checked-in snapshot. The query
 * route remains the fallback for other API records and existing shared links.
 */
export function epornerPerformerHref(performer: PerformerProfileRecord, directoryPage?: number): string {
  const known = getEpornerPerformerById(performer.id);
  if (known) {
    const params = new URLSearchParams();
    if (directoryPage && directoryPage > 1) params.set("page", String(directoryPage));
    const query = params.toString();
    return `${epornerPerformerPath(known.id)}${query ? `?${query}` : ""}`;
  }

  const params = new URLSearchParams({ id: String(performer.id), name: performer.name, source: performer.url });
  if (performer.gender) params.set("gender", performer.gender);
  if (performer.videos !== undefined) params.set("videos", String(performer.videos));
  if (performer.photos !== undefined) params.set("photos", String(performer.photos));
  if (directoryPage && directoryPage > 1) params.set("page", String(directoryPage));
  return `/discover/pornstars/profile/?${params.toString()}`;
}
