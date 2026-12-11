// The rules of the minimum radius: the faces coloured where they bend more tightly than a limit.
import { surfaceTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";
import { READY } from "./ready.ts";

export type MinRadiusSettings = SettingsOf<"minRadius">;

/** Radii below 10 mm, hollow and raised ones, cut at least "fine", body edges drawn over it. */
export const MIN_RADIUS_DEFAULTS: Readonly<MinRadiusSettings> = { limit: 10, side: "both", accuracy: "fine", showEdges: true };

export const minRadiusRules = defineAnalysisRules<"minRadius">({
  kind: "minRadius",
  ready: READY,
  group: "faces",
  rank: 50,
  shows: "colours",
  targets: surfaceTargets,
  defaults: () => ({ ...MIN_RADIUS_DEFAULTS }),
});
