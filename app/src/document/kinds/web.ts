// The rules of the step kind "web": one rib per curve, built one after another into the same body.
import type { WebFeature } from "../types.ts";
import { bodyRef, geomRefs } from "./refs.ts";
import { defineKind } from "./types.ts";

export const webRules = defineKind<WebFeature>({
  type: "web",
  refs: (feature) => [...geomRefs("curves", feature.curves, "curve", 1, true), bodyRef("body", feature.body, true)],
  fieldSigns: { thickness: "positive", depth: "positive" },
});
