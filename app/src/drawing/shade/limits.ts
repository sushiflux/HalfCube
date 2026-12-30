// How large a filled view may get. Beyond these the filling gets coarser or is left out; the lines are never touched by it.

export const SHADE_LIMITS = {
  /** Points of a filling per mm of paper: 300 per inch. */
  pointsPerMm: 300 / 25.4,
  /** Points along one side of a filling, of one view, and of all filled views of one sheet together. */
  side: 4000,
  view: 8_000_000,
  sheet: 24_000_000,
  /** Triangles of one view, every place of a body counted. */
  triangles: 10_000_000,
  /** Points that may be worked on for one view, rows included: a mesh that lies over itself very often ends here. */
  work: 600_000_000,
  /** For filling one view, once its meshes are there. */
  timeMs: 30_000,
  /** Fillings that are kept; those that are wanted right now stay even beyond it. */
  cacheBytes: 64 * 1024 * 1024,
} as const;

/** The display mesh lies at most 0.05 mm off its surface, which up to this scale stays under half the outline on paper; above it the very fine mesh is taken. */
export const SHADE_DISPLAY_MESH_UP_TO = 4;

export interface ShadeSize {
  readonly columns: number;
  readonly rows: number;
}

/** The points of the fillings of one sheet, from the sizes of their pictures on paper (mm): each within the limit of a view, all together within that of a sheet. */
export function shadeSizes(papers: readonly { readonly width: number; readonly height: number }[]): ShadeSize[] {
  const { pointsPerMm, side, view, sheet } = SHADE_LIMITS;
  const own = papers.map(({ width, height }) => {
    const columns = Math.max(1, width * pointsPerMm), rows = Math.max(1, height * pointsPerMm);
    const keep = Math.min(1, side / columns, side / rows, Math.sqrt(view / (columns * rows)));
    return { columns: columns * keep, rows: rows * keep };
  });
  const all = own.reduce((sum, s) => sum + s.columns * s.rows, 0);
  const keep = all > sheet ? Math.sqrt(sheet / all) : 1;
  return own.map((s) => ({ columns: Math.max(1, Math.floor(s.columns * keep)), rows: Math.max(1, Math.floor(s.rows * keep)) }));
}
