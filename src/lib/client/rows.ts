/**
 * Small, dependency-free row normalisation helpers shared by the browser API
 * and realtime subscriptions.
 *
 * Keep this module separate from `client/api.ts`: realtime only needs row
 * camelisation and must not pull the complete Supabase API into its bundle.
 */
export function camelizeRow<T = Record<string, any>>(row: any): T {
  if (!row || typeof row !== "object") return row;
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key.replace(/_([a-z0-9])/g, (_, character: string) => character.toUpperCase())] = value;
  }
  return out as T;
}

export const camelizeRows = <T = any>(rows: unknown): T[] =>
  Array.isArray(rows) ? rows.map((row) => camelizeRow(row)) : [];
