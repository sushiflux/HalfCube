// The rules of the zebra: stripes of a mirrored environment on the faces of bodies.
import { surfaceTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";

export type ZebraSettings = SettingsOf<"zebra">;

/** Zebra: horizontal stripes 14 degrees apart, fixed to the environment, cut at least "fine", body edges drawn over them. */
export const ZEBRA_DEFAULTS: Readonly<ZebraSettings> = { direction: "horizontal", spacing: 14, fixedTo: "environment", accuracy: "fine", showEdges: true };

export const zebraRules = defineAnalysisRules<"zebra">({
  kind: "zebra",
  ready: true,
  group: "faces",
  rank: 10,
  shows: "colours",
  targets: surfaceTargets,
  defaults: () => ({ ...ZEBRA_DEFAULTS }),
});
