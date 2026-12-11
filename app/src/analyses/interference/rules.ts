// The rules of the overlap check: which bodies take up the same space.
import { interferenceTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";
import { READY } from "./ready.ts";

export type InterferenceSettings = SettingsOf<"interference">;

/** Only overlaps, not the bodies that merely touch. */
export const INTERFERENCE_DEFAULTS: Readonly<InterferenceSettings> = { showTouching: false };

export const interferenceRules = defineAnalysisRules<"interference">({
  kind: "interference",
  ready: READY,
  group: "bodies",
  rank: 20,
  shows: "own",
  targets: interferenceTargets,
  defaults: () => ({ ...INTERFERENCE_DEFAULTS }),
});
