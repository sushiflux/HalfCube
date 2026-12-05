// The rules of the step kind "remove": bodies taken away from this point of the timeline on. The steps that made them stay. The
// bodies are read, not changed, and they end with the step. The twin of the engine's check (engine/src/features/remove.cpp).
import type { RemoveFeature } from "../types.ts";
import { distinctBodiesProblems } from "./parts.ts";
import { bodyRefs } from "./refs.ts";
import { defineKind } from "./types.ts";

export const removeRules = defineKind<RemoveFeature>({
  type: "remove",
  refs: (feature) => bodyRefs("bodies", feature.bodies),
  endsBodies: (feature) => feature.bodies,
  problems: (feature, check) => distinctBodiesProblems("bodies", feature.bodies, check, feature.id),
});
