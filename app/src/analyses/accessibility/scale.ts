// The look of the accessibility display: two colours, one for the triangles that are covered (value 0) and one for those that can be reached (value 1). The
// engine cuts the triangles where the answer changes, so all points of a triangle have the same value and the border between the two colours is an edge
// between triangles: crisp, never a gradient. Pure functions, tested in Node.
import { ACCESSIBILITY_COLOURS } from "../../theme/analysis-colours.ts";
import type { AnalysisScale } from "../../viewport/types.ts";

/** Band 0 is the value 0 (covered), band 1 the value 1 (free). One object: its colours are uploaded once. */
export const ACCESSIBILITY_SCALE: AnalysisScale = { kind: "bands", colours: [ACCESSIBILITY_COLOURS.covered, ACCESSIBILITY_COLOURS.free] };

/** Two bands from -0.5 to 1.5 give the values 0 and 1 a band of their own (viewport/types.ts, AnalysisScale). */
export const ACCESSIBILITY_RANGE = { lo: -0.5, hi: 1.5 } as const;

/** The engine's byte per point (1 = free) as the value per vertex the scalar look reads. */
export function accessibilityValues(free: Uint8Array): Float32Array {
  const values = new Float32Array(free.length);
  for (let i = 0; i < free.length; i++) values[i] = free[i] === 0 ? 0 : 1;
  return values;
}

/** What the properties and the legend read of an entry. */
export interface AccessibilityFacts {
  /** The share of the area of the coloured faces that can be reached, 0 to 1. */
  readonly freeShare: number;
}

/** The share of the area of all bodies together that can be reached; 0 when there is no area. */
export function freeShareOf(answers: readonly { readonly freeArea: number; readonly coveredArea: number }[]): number {
  const reached = answers.reduce((sum, a) => sum + a.freeArea, 0);
  const all = answers.reduce((sum, a) => sum + a.coveredArea, reached);
  return all > 0 ? reached / all : 0;
}

/** The facts of a status, or null when it carries none of this kind. */
export function factsOf(facts: unknown): AccessibilityFacts | null {
  const share = (facts as Partial<AccessibilityFacts> | null | undefined)?.freeShare;
  return typeof share === "number" && Number.isFinite(share) ? { freeShare: share } : null;
}

/** A share as a whole percentage; a share that is not 0 or 1 never shows as 0 % or 100 %. */
export function percentText(share: number): string {
  const p = Math.max(0, Math.min(1, share)) * 100;
  if (p <= 0) return "0 %";
  if (p >= 100) return "100 %";
  if (p < 1) return "< 1 %";
  if (p > 99) return "> 99 %";
  return `${Math.round(p)} %`;
}
