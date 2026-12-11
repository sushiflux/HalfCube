// The rules of the curvature map: the faces of bodies coloured by their Gaussian, mean or maximum curvature.
import type { CurvatureMapAnalysis, CurvatureRange } from "../../document/types.ts";
import { surfaceTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";

export type CurvatureMapSettings = SettingsOf<"curvatureMap">;

/** The manual range a new curvature map starts with (and keeps while the mode is auto): symmetric around 0, in 1/mm. */
export const DEFAULT_CURVATURE_RANGE: Readonly<CurvatureRange> = { mode: "auto", min: -0.1, max: 0.1 };

/**
 * The manual range a kind starts with: ±0.1 1/mm for the mean and the maximum curvature, ±0.01 1/mm^2 for the Gaussian one (a product
 * of two curvatures is much smaller than they are). The sequential maximum curvature uses only the part above 0 of it.
 */
export const DEFAULT_MANUAL_BOUND: Readonly<Record<CurvatureMapAnalysis["curvature"], number>> = { gaussian: 0.01, mean: 0.1, max: 0.1 };

/** The range of the defaults of a kind, with the mode kept as given. */
export const defaultRangeFor = (curvature: CurvatureMapAnalysis["curvature"], mode: CurvatureRange["mode"] = "auto"): CurvatureRange => ({
  mode,
  min: -DEFAULT_MANUAL_BOUND[curvature],
  max: DEFAULT_MANUAL_BOUND[curvature],
});

/**
 * The settings patch for choosing another curvature kind on a map. A range that still is the default of the current kind was never
 * touched by the user: it gets the default of the new kind (the Gaussian curvature is in 1/mm^2, the others in 1/mm, so ±0.1 and ±0.01),
 * the mode is kept. A range the user changed stays as typed, whatever the kind. The same kind gives an empty patch.
 */
export function curvatureKindPatch(entry: CurvatureMapAnalysis, next: CurvatureMapAnalysis["curvature"]): Partial<CurvatureMapSettings> {
  if (next === entry.curvature) return {};
  const current = defaultRangeFor(entry.curvature, entry.range.mode);
  const untouched = entry.range.min === current.min && entry.range.max === current.max;
  return untouched ? { curvature: next, range: defaultRangeFor(next, entry.range.mode) } : { curvature: next };
}

/** Curvature map: mean curvature (the Gaussian one is 0 on every plane and cylinder), automatic range, fine, edges drawn. */
export const CURVATURE_MAP_DEFAULTS: Readonly<CurvatureMapSettings> = { curvature: "mean", range: DEFAULT_CURVATURE_RANGE, accuracy: "fine", showEdges: true };

/** The limits between the fields of the range: it spans something, and for the maximum curvature (never negative) it reaches above 0. */
function rangeIssues({ range, curvature }: Pick<CurvatureMapAnalysis, "range" | "curvature">, path: string): string[] {
  const out: string[] = [];
  if (!(range.min < range.max)) out.push(`${path}.range.min (${range.min}) must be less than range.max (${range.max}).`);
  // The maximum curvature is never negative, so its colour bar runs from 0 (or the stored minimum, when that is above 0) up to range.max.
  if (curvature === "max" && !(range.max > 0)) out.push(`${path}.range.max (${range.max}) must be greater than 0 for the maximum curvature, which is never negative.`);
  return out;
}

export const curvatureMapRules = defineAnalysisRules<"curvatureMap">({
  kind: "curvatureMap",
  ready: true,
  group: "faces",
  rank: 20,
  shows: "colours",
  targets: surfaceTargets,
  defaults: () => ({ ...CURVATURE_MAP_DEFAULTS, range: { ...CURVATURE_MAP_DEFAULTS.range } }),
  settingIssues: rangeIssues,
});
