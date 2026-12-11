// The rules of the isocurves: lines on the faces along which one surface parameter stays the same.
import { surfaceTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";
import { READY } from "./ready.ts";

export type IsocurvesSettings = SettingsOf<"isocurves">;

/** Ten lines per direction and face. */
export const ISOCURVES_DEFAULTS: Readonly<IsocurvesSettings> = { count: 10 };

export const isocurvesRules = defineAnalysisRules<"isocurves">({
  kind: "isocurves",
  ready: READY,
  group: "curves",
  rank: 20,
  shows: "own",
  targets: surfaceTargets,
  defaults: () => ({ ...ISOCURVES_DEFAULTS }),
});
