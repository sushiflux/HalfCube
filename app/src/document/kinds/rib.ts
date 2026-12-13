// The rules of the step kind "rib": a wall of the given thickness along open sketch curves, grown until it meets the body and joined to
// it. The body it joins to is changed; it is no BodyOperation.
import type { RibFeature } from "../types.ts";
import { bodyRef, geomRefs } from "./refs.ts";
import { defineKind } from "./types.ts";

export const ribRules = defineKind<RibFeature>({
  type: "rib",
  refs: (feature) => [...geomRefs("curves", feature.curves, "curve", 1, true), bodyRef("body", feature.body, true)],
  fieldSigns: { thickness: "positive", depth: "positive" },
});
