const CATEGORY_CHIP_PALETTE = [
  {
    idle: "border-red-400/30 bg-red-500/10 text-red-200 hover:border-red-300/60 hover:bg-red-500/20 hover:text-red-100 focus-visible:ring-red-300",
    active: "border-red-300 bg-red-600 text-white shadow-md shadow-red-950/40 focus-visible:ring-red-300",
  },
  {
    idle: "border-yellow-400/30 bg-yellow-500/10 text-yellow-200 hover:border-yellow-300/60 hover:bg-yellow-500/20 hover:text-yellow-100 focus-visible:ring-yellow-300",
    active: "border-yellow-300 bg-yellow-500 text-slate-950 shadow-md shadow-yellow-950/40 focus-visible:ring-yellow-300",
  },
  {
    idle: "border-green-400/30 bg-green-500/10 text-green-200 hover:border-green-300/60 hover:bg-green-500/20 hover:text-green-100 focus-visible:ring-green-300",
    active: "border-green-300 bg-green-600 text-white shadow-md shadow-green-950/40 focus-visible:ring-green-300",
  },
  {
    idle: "border-blue-400/30 bg-blue-500/10 text-blue-200 hover:border-blue-300/60 hover:bg-blue-500/20 hover:text-blue-100 focus-visible:ring-blue-300",
    active: "border-blue-300 bg-blue-600 text-white shadow-md shadow-blue-950/40 focus-visible:ring-blue-300",
  },
  {
    idle: "border-indigo-400/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-300/60 hover:bg-indigo-500/20 hover:text-indigo-100 focus-visible:ring-indigo-300",
    active: "border-indigo-300 bg-indigo-600 text-white shadow-md shadow-indigo-950/40 focus-visible:ring-indigo-300",
  },
  {
    idle: "border-violet-400/30 bg-violet-500/10 text-violet-200 hover:border-violet-300/60 hover:bg-violet-500/20 hover:text-violet-100 focus-visible:ring-violet-300",
    active: "border-violet-300 bg-violet-600 text-white shadow-md shadow-violet-950/40 focus-visible:ring-violet-300",
  },
] as const;

/** Stable color assignment so a category keeps its color across Discover and detail pages. */
export function getCategoryChipClasses(categoryId: number, isActive = false): string {
  const paletteIndex = Math.abs(categoryId) % CATEGORY_CHIP_PALETTE.length;
  const palette = CATEGORY_CHIP_PALETTE[paletteIndex];
  return isActive ? palette.active : palette.idle;
}
