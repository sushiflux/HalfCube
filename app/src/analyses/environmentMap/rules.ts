// The rules of the environment map: the faces mirror a surrounding.
import { surfaceTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";
import { READY } from "./ready.ts";

export type EnvironmentMapSettings = SettingsOf<"environmentMap">;

/** The room of the environment light, cut at least "fine", body edges drawn over it. */
export const ENVIRONMENT_MAP_DEFAULTS: Readonly<EnvironmentMapSettings> = { environment: "room", accuracy: "fine", showEdges: true };

export const environmentMapRules = defineAnalysisRules<"environmentMap">({
  kind: "environmentMap",
  ready: READY,
  group: "faces",
  rank: 30,
  shows: "colours",
  targets: surfaceTargets,
  defaults: () => ({ ...ENVIRONMENT_MAP_DEFAULTS }),
});
