// The rules of the curvature comb: teeth on edges and sketch curves whose length follows the curvature.
import { combTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";

export type CombSettings = SettingsOf<"curvatureComb">;

/** Curvature comb: 100 teeth, tooth length 20 mm per 1/mm, the envelope drawn, teeth outside. */
export const COMB_DEFAULTS: Readonly<CombSettings> = { teeth: 100, lengthScale: 20, envelope: true, side: "outside" };

export const curvatureCombRules = defineAnalysisRules<"curvatureComb">({
  kind: "curvatureComb",
  ready: true,
  group: "curves",
  rank: 10,
  shows: "own",
  targets: combTargets,
  defaults: () => ({ ...COMB_DEFAULTS }),
});
