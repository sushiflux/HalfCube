// The sizes of holes for metric screws, as the standards give them: the pitch of the coarse thread, the clearance hole for a screw (three fits),
// the counterbore for a cylinder-head screw with hexagon socket, the 90 degree countersink for a countersunk screw, the hole a thread is cut
// into, and the point angle of a twist drill. Pure data and small functions, no React and no engine.
//
// This file is the one place these numbers live for the hole dialog, which takes its start values from it. The thread step has a table of its own
// (steps/thread/standards.ts) with the same nominal diameters and pitches for every size of this one (tests/unit/steps/thread.test.ts holds the two
// together), so a screw size means the same in both. The shape of what it exports is stable: the tables are lists of rows with the
// numbers in mm, the lookups take a size as written in the standards ("M6", "M2.5") and give back a number or nothing for a size the table
// does not have. Every table says which standard its numbers come from; the places where each source was read are kept by the project, not here.
//
// Values are the ones the standards tabulate for the preferred sizes; they are not computed, except where a row says so (the thread hole).

/** The fits of a clearance hole in ISO 273: fine, medium (the preferred one) and coarse. */
export type ClearanceFit = "fine" | "medium" | "coarse";

export const CLEARANCE_FITS: readonly ClearanceFit[] = ["fine", "medium", "coarse"];

/** The fit a new hole takes: the preferred row of the standard. */
export const DEFAULT_CLEARANCE_FIT: ClearanceFit = "medium";

/** The point angle of a twist drill for general work (the common standard value, deg). A new blind hole has a flat bottom; the dialog offers this angle for a drill point. */
export const DRILL_POINT_ANGLE_DEG = 118;

/** The angle of the countersink for countersunk screws (ISO 10642, 90 degrees across the cone). */
export const COUNTERSINK_ANGLE_DEG = 90;

/** The names of the standards the numbers come from, as stored in a hole's `standard.norm` and `thread.standard`. */
export const STANDARD_NAMES = {
  /** Clearance holes for screws. */
  clearance: "ISO 273",
  /** Thread pitches of the metric thread (the coarse series). */
  pitch: "ISO 261",
  /** Counterbores for cylinder-head screws with hexagon socket. */
  counterbore: "ISO 4762",
  /** Countersinks for countersunk screws with hexagon socket. */
  countersink: "ISO 10642",
  /** The metric thread itself. */
  thread: "ISO metric",
} as const;

/** The thread class of an internal thread a new cosmetic thread starts with (ISO 965-1 tolerance class 6H, the usual one). */
export const DEFAULT_THREAD_FIT = "6H";

/** One row of the size table: the size as the standards write it, the nominal diameter and the pitch of the coarse thread (ISO 261). */
export interface ThreadSize {
  size: string;
  /** The nominal (major) diameter of the thread, mm. */
  nominal: number;
  /** The pitch of the coarse thread, mm. */
  pitch: number;
}

/** The metric sizes of the tables, smallest first. M3.5, M14, M18, M22 and M27 are the standards' non-preferred sizes. */
export const METRIC_SIZES: readonly ThreadSize[] = [
  { size: "M1.6", nominal: 1.6, pitch: 0.35 },
  { size: "M2", nominal: 2, pitch: 0.4 },
  { size: "M2.5", nominal: 2.5, pitch: 0.45 },
  { size: "M3", nominal: 3, pitch: 0.5 },
  { size: "M3.5", nominal: 3.5, pitch: 0.6 },
  { size: "M4", nominal: 4, pitch: 0.7 },
  { size: "M5", nominal: 5, pitch: 0.8 },
  { size: "M6", nominal: 6, pitch: 1 },
  { size: "M8", nominal: 8, pitch: 1.25 },
  { size: "M10", nominal: 10, pitch: 1.5 },
  { size: "M12", nominal: 12, pitch: 1.75 },
  { size: "M14", nominal: 14, pitch: 2 },
  { size: "M16", nominal: 16, pitch: 2 },
  { size: "M18", nominal: 18, pitch: 2.5 },
  { size: "M20", nominal: 20, pitch: 2.5 },
  { size: "M22", nominal: 22, pitch: 2.5 },
  { size: "M24", nominal: 24, pitch: 3 },
  { size: "M27", nominal: 27, pitch: 3 },
  { size: "M30", nominal: 30, pitch: 3.5 },
  { size: "M36", nominal: 36, pitch: 4 },
];

/** A clearance hole row (ISO 273): the diameters of the three fits, mm. */
export interface ClearanceRow {
  size: string;
  fine: number;
  medium: number;
  coarse: number;
}

/** ISO 273 clearance holes for metric screws. */
export const CLEARANCE_HOLES: readonly ClearanceRow[] = [
  { size: "M1.6", fine: 1.7, medium: 1.8, coarse: 2 },
  { size: "M2", fine: 2.2, medium: 2.4, coarse: 2.6 },
  { size: "M2.5", fine: 2.7, medium: 2.9, coarse: 3.1 },
  { size: "M3", fine: 3.2, medium: 3.4, coarse: 3.6 },
  { size: "M3.5", fine: 3.7, medium: 3.9, coarse: 4.2 },
  { size: "M4", fine: 4.3, medium: 4.5, coarse: 4.8 },
  { size: "M5", fine: 5.3, medium: 5.5, coarse: 5.8 },
  { size: "M6", fine: 6.4, medium: 6.6, coarse: 7 },
  { size: "M8", fine: 8.4, medium: 9, coarse: 10 },
  { size: "M10", fine: 10.5, medium: 11, coarse: 12 },
  { size: "M12", fine: 13, medium: 13.5, coarse: 14.5 },
  { size: "M14", fine: 15, medium: 15.5, coarse: 16.5 },
  { size: "M16", fine: 17, medium: 17.5, coarse: 18.5 },
  { size: "M18", fine: 19, medium: 20, coarse: 21 },
  { size: "M20", fine: 21, medium: 22, coarse: 24 },
  { size: "M22", fine: 23, medium: 24, coarse: 26 },
  { size: "M24", fine: 25, medium: 26, coarse: 28 },
  { size: "M27", fine: 28, medium: 30, coarse: 32 },
  { size: "M30", fine: 31, medium: 33, coarse: 35 },
  { size: "M36", fine: 37, medium: 39, coarse: 42 },
];

/** A counterbore row (ISO 4762 screws): the diameter and the depth of the counterbore, mm. */
export interface CounterboreRow {
  size: string;
  diameter: number;
  depth: number;
}

/** Counterbores for cylinder-head screws with hexagon socket (ISO 4762). */
export const COUNTERBORES: readonly CounterboreRow[] = [
  { size: "M1.6", diameter: 3.5, depth: 1.7 },
  { size: "M2", diameter: 4.3, depth: 2.1 },
  { size: "M2.5", diameter: 5, depth: 3 },
  { size: "M3", diameter: 6, depth: 3.4 },
  { size: "M3.5", diameter: 6.5, depth: 3.9 },
  { size: "M4", diameter: 8, depth: 4.4 },
  { size: "M5", diameter: 10, depth: 5.4 },
  { size: "M6", diameter: 11, depth: 6.4 },
  { size: "M8", diameter: 15, depth: 8.6 },
  { size: "M10", diameter: 18, depth: 10.6 },
  { size: "M12", diameter: 20, depth: 12.6 },
  { size: "M14", diameter: 24, depth: 14.6 },
  { size: "M16", diameter: 26, depth: 16.6 },
  { size: "M18", diameter: 30, depth: 18.6 },
  { size: "M20", diameter: 33, depth: 20.6 },
  { size: "M22", diameter: 36, depth: 22.8 },
  { size: "M24", diameter: 40, depth: 24.8 },
  { size: "M30", diameter: 50, depth: 31 },
  { size: "M36", diameter: 58, depth: 37 },
];

/** A countersink row (ISO 10642 screws): the diameter of the cone at the surface, mm. The angle is always COUNTERSINK_ANGLE_DEG. */
export interface CountersinkRow {
  size: string;
  diameter: number;
}

/** Countersinks for countersunk screws with hexagon socket (ISO 10642), 90 degrees. */
export const COUNTERSINKS: readonly CountersinkRow[] = [
  { size: "M2", diameter: 4.7 },
  { size: "M2.5", diameter: 5.9 },
  { size: "M3", diameter: 6.7 },
  { size: "M4", diameter: 9 },
  { size: "M5", diameter: 11.2 },
  { size: "M6", diameter: 13.4 },
  { size: "M8", diameter: 17.9 },
  { size: "M10", diameter: 22.4 },
  { size: "M12", diameter: 26.9 },
  { size: "M14", diameter: 30.8 },
  { size: "M16", diameter: 33.6 },
  { size: "M20", diameter: 40.3 },
];

// ----------------------------------------------------------------------------------------------------------------- lookups

/** The sizes that have a row in the size table, as the dialog offers them. */
export function knownSizes(): string[] {
  return METRIC_SIZES.map((s) => s.size);
}

/**
 * A size as the user may have typed it ("m6", " M 6 ", "M2,5") written the way the tables have it ("M6", "M2.5"); null for anything that is
 * not an M and a number.
 */
export function normalSize(text: string): string | null {
  const match = /^m\s*(\d+(?:[.,]\d+)?)$/i.exec(text.trim());
  if (!match) return null;
  const number = Number(match[1]!.replace(",", "."));
  return Number.isFinite(number) && number > 0 ? `M${String(number)}` : null;
}

/** The row of the size table for a size (typed loosely or as in the tables), or undefined. */
export function sizeRow(size: string): ThreadSize | undefined {
  const normal = normalSize(size) ?? size;
  return METRIC_SIZES.find((s) => s.size === normal);
}

/** The pitch of the coarse thread of a size, mm. */
export function coarsePitch(size: string): number | undefined {
  return sizeRow(size)?.pitch;
}

/** The diameter of the clearance hole for a screw of this size and fit (ISO 273), mm. */
export function clearanceDiameter(size: string, fit: ClearanceFit = DEFAULT_CLEARANCE_FIT): number | undefined {
  const normal = normalSize(size) ?? size;
  return CLEARANCE_HOLES.find((r) => r.size === normal)?.[fit];
}

/**
 * The diameter of the hole a thread of this size is cut into, mm: the nominal diameter less the pitch (the coarse one unless another is named). This is the rule of
 * thumb for metric threads (it gives 5 mm for M6, 8.5 mm for M10; the tapping drill tables differ from it by a tenth of a millimetre for some
 * sizes, for example 6.8 mm against 6.75 mm for M8), computed here, not tabulated.
 */
export function threadHoleDiameter(size: string, pitch?: number): number | undefined {
  const row = sizeRow(size);
  if (!row) return undefined;
  return Math.round((row.nominal - (pitch ?? row.pitch)) * 1000) / 1000;
}

/** The counterbore for a cylinder-head screw of this size (ISO 4762), mm. */
export function counterboreFor(size: string): { diameter: number; depth: number } | undefined {
  const normal = normalSize(size) ?? size;
  const row = COUNTERBORES.find((r) => r.size === normal);
  return row ? { diameter: row.diameter, depth: row.depth } : undefined;
}

/** The countersink for a countersunk screw of this size (ISO 10642), mm and degrees. */
export function countersinkFor(size: string): { diameter: number; angle: number } | undefined {
  const normal = normalSize(size) ?? size;
  const row = COUNTERSINKS.find((r) => r.size === normal);
  return row ? { diameter: row.diameter, angle: COUNTERSINK_ANGLE_DEG } : undefined;
}
