// The rules of the step kind "sweep": closed sketch regions swept along a path into a tool body.
import type { SweepFeature } from "../types.ts";
import { geomRefs, profileRefs } from "./refs.ts";
import { defineKind } from "./types.ts";

export const sweepRules = defineKind<SweepFeature>({
  type: "sweep",
  refs: (feature) => [...profileRefs("profiles", feature.profiles), ...geomRefs("path", feature.path, "curve")],
  operation: (feature) => feature,
  fieldSigns: { scale: "positive" },
});
