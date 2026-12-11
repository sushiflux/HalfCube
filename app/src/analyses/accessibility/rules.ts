// The rules of the accessibility: the faces coloured by whether they can be seen from a direction.
import { surfaceTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";
import { READY } from "./ready.ts";

export type AccessibilitySettings = SettingsOf<"accessibility">;

/** Seen from above (+Z), cut at least "fine", body edges drawn over it. */
export const ACCESSIBILITY_DEFAULTS: Readonly<AccessibilitySettings> = { direction: { kind: "originAxis", axis: "z" }, flip: false, accuracy: "fine", showEdges: true };

export const accessibilityRules = defineAnalysisRules<"accessibility">({
  kind: "accessibility",
  ready: READY,
  group: "faces",
  rank: 60,
  shows: "colours",
  targets: surfaceTargets,
  defaults: () => structuredClone(ACCESSIBILITY_DEFAULTS) as AccessibilitySettings,
});
