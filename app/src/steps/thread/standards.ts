// The thread standards the thread dialog offers, and the rules around them: which size fits a cylindrical face, which pitch and tolerance
// class go with it. Pure data and functions, no React, run in Node.
//
// This offers one standard (decision): ISO metric threads M1.6 to M36 (ISO 261 sizes of the first and second choice in that range), with the
// tolerance class 6g for an outer and 6H for an inner thread. A size has its coarse pitch here and its fine pitches in steps/common/
// metric-pitches.ts; a pitch of the user's own goes with it as well (form.ts). Inch threads are not offered. The numbers are facts of the standard taken from a public table; the
// text of the standard is not used. A step stores the size's name, pitch and nominal diameter itself, so a thread does
// not change when this table does.
//
// Every thread has the 60 degree basic profile (ISO 68-1): H = sqrt(3)/2 x pitch; the thread is 5/8 H deep, so the minor diameter is the
// nominal (major) one minus 5 sqrt(3)/8 x pitch (1.082532 x pitch). The engine works with the same profile (engine/src/features/thread_ops.hpp).
//
// The hole step has a table of its own (steps/hole/standards.ts, M1.6 to M36, which also holds the clearance holes and counterbores). The two
// tables carry the same nominal diameters and pitches wherever they overlap, and this one reaches as far as that one, so a hole made for an M30
// screw can be given an M30 thread; tests/unit/steps/thread.test.ts holds the two together. This table has three sizes more (M1.8, M7 and M33 of the
// second choice of ISO 261) because a thread on a face needs no screw to go with it.

import { finePitches, samePitch } from "../common/metric-pitches.ts";

/** One size of a standard, in mm. */
export interface ThreadSize {
  /** The name the standard gives it ("M10"; a decimal point in the stored name, "M1.6"). */
  readonly name: string;
  /** The nominal (major) diameter. */
  readonly diameter: number;
  /** The coarse pitch. */
  readonly pitch: number;
}

export type ThreadStandardId = "isoMetric";

export interface ThreadStandard {
  readonly id: ThreadStandardId;
  /** Smallest first. */
  readonly sizes: readonly ThreadSize[];
  /** The tolerance class of an outer and of an inner thread. */
  readonly fit: { readonly outer: string; readonly inner: string };
}

const metric = (diameter: number, pitch: number): ThreadSize => ({ name: `M${diameter}`, diameter, pitch });

/** ISO metric coarse threads M1.6 to M36 (ISO 261, coarse pitch). */
export const ISO_METRIC_COARSE: readonly ThreadSize[] = [
  metric(1.6, 0.35),
  metric(1.8, 0.35),
  metric(2, 0.4),
  metric(2.5, 0.45),
  metric(3, 0.5),
  metric(3.5, 0.6),
  metric(4, 0.7),
  metric(5, 0.8),
  metric(6, 1),
  metric(7, 1),
  metric(8, 1.25),
  metric(10, 1.5),
  metric(12, 1.75),
  metric(14, 2),
  metric(16, 2),
  metric(18, 2.5),
  metric(20, 2.5),
  metric(22, 2.5),
  metric(24, 3),
  metric(27, 3),
  metric(30, 3.5),
  metric(33, 3.5),
  metric(36, 4),
];

export const THREAD_STANDARDS: Readonly<Record<ThreadStandardId, ThreadStandard>> = {
  isoMetric: { id: "isoMetric", sizes: ISO_METRIC_COARSE, fit: { outer: "6g", inner: "6H" } },
};

/** The standard a new thread takes. */
export const DEFAULT_STANDARD: ThreadStandardId = "isoMetric";

export function standardOf(id: string): ThreadStandard | undefined {
  return Object.hasOwn(THREAD_STANDARDS, id) ? THREAD_STANDARDS[id as ThreadStandardId] : undefined;
}

/** How deep the basic profile is below its crest: 5/8 H (0.541266 x pitch). */
export function profileDepth(pitch: number): number {
  return ((5 * Math.sqrt(3)) / 16) * pitch;
}

/** The minor diameter of the basic profile. */
export function minorDiameter(size: Pick<ThreadSize, "diameter" | "pitch">): number {
  return size.diameter - 2 * profileDepth(size.pitch);
}

/** The usual tap drill: the nominal diameter minus the pitch (the rule the source gives for metric threads). */
export function tapDrill(size: Pick<ThreadSize, "diameter" | "pitch">): number {
  return size.diameter - size.pitch;
}

/** The tolerance class of a thread of this standard on this side. */
export function fitOf(standard: ThreadStandard, internal: boolean): string {
  return internal ? standard.fit.inner : standard.fit.outer;
}

/** The pitches of the tables for a size, coarsest (the coarse pitch) first. */
export function tablePitches(size: ThreadSize): readonly number[] {
  return [size.pitch, ...finePitches(size.name)];
}

/** Whether a pitch is one of the tables for this size. */
export function isTablePitch(size: ThreadSize, pitch: number): boolean {
  return tablePitches(size).some((p) => samePitch(p, pitch));
}

/**
 * What a designation names: the size, and the pitch when one is written behind it ("M12x1.25", "M12 × 1,25", "M12"). Undefined when the standard
 * does not have the size or the pitch is no number above 0.
 */
export function readDesignation(standard: ThreadStandard, text: string): { size: ThreadSize; pitch?: number } | undefined {
  const [name, pitchText, ...rest] = text.split(/[x×]/i);
  const size = rest.length === 0 ? sizeByText(standard, name!) : undefined;
  if (!size || pitchText === undefined) return size ? { size } : undefined;
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*$/.exec(pitchText);
  const pitch = m ? Number(m[1]!.replace(",", ".")) : 0;
  return pitch > 0 ? { size, pitch } : undefined;
}

/**
 * The size a text names: "M10", "m10", "M 10", "10", "M1,6" and "M1.6" all name a size of the table. Undefined for anything else (a size
 * the standard does not have, a pitch written behind it).
 */
export function sizeByText(standard: ThreadStandard, text: string): ThreadSize | undefined {
  const m = /^\s*[mM]?\s*(\d+(?:[.,]\d+)?)\s*$/.exec(text);
  if (!m) return undefined;
  const diameter = Number(m[1]!.replace(",", "."));
  return standard.sizes.find((s) => s.diameter === diameter);
}

/** The name of a size as the language writes it: "M1,6" with a decimal comma, "M1.6" with a point. */
export function sizeText(size: Pick<ThreadSize, "name">, decimalComma: boolean): string {
  return decimalComma ? size.name.replace(".", ",") : size.name;
}

/** How far a face may lie outside the depth of a thread and still carry it: drawn diameters are rarely exact to the micrometre. */
const FIT_TOLERANCE_MM = 0.01;

/**
 * Whether a size can sit on a face of this diameter: the face lies within the depth of the thread, between its minor and its nominal
 * diameter (an outer thread is usually drawn at the nominal diameter, an inner one at the tap drill or the minor diameter).
 */
export function sizeFits(size: Pick<ThreadSize, "diameter" | "pitch">, faceDiameter: number): boolean {
  return faceDiameter >= minorDiameter(size) - FIT_TOLERANCE_MM && faceDiameter <= size.diameter + FIT_TOLERANCE_MM;
}

/**
 * The size that fits a face best: an outer thread the one whose nominal diameter is nearest to the face, an inner one the one whose tap drill
 * is nearest, among the sizes the face fits; when none fits, the nearest all the same (the dialog then says that it does not fit).
 */
export function suggestSize(standard: ThreadStandard, faceDiameter: number, internal: boolean): ThreadSize {
  const target = (s: ThreadSize) => (internal ? tapDrill(s) : s.diameter);
  const fitting = standard.sizes.filter((s) => sizeFits(s, faceDiameter));
  const pool = fitting.length > 0 ? fitting : standard.sizes;
  let best = pool[0]!;
  for (const s of pool) if (Math.abs(target(s) - faceDiameter) < Math.abs(target(best) - faceDiameter)) best = s;
  return best;
}
