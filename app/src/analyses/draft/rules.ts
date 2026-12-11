// The rules of the draft angle: the faces coloured by their angle to a pull direction.
import { surfaceTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";
import { READY } from "./ready.ts";

export type DraftSettings = SettingsOf<"draft">;

/** Pulled upwards (+Z), 1 degree wanted, cut at least "fine", body edges drawn over it. */
export const DRAFT_DEFAULTS: Readonly<DraftSettings> = { direction: { kind: "originAxis", axis: "z" }, flip: false, minAngle: 1, accuracy: "fine", showEdges: true };

export const draftRules = defineAnalysisRules<"draft">({
  kind: "draft",
  ready: READY,
  group: "faces",
  rank: 40,
  shows: "colours",
  targets: surfaceTargets,
  defaults: () => structuredClone(DRAFT_DEFAULTS) as DraftSettings,
});
