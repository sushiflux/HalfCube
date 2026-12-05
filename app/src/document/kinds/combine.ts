// The rules of the step kind "combine": tool bodies joined to, cut from or intersected with a target body, one tool after the other // 5g). The target keeps its id and is changed in place; the tools end with the step unless keepTools (they are read, never changed). The twin of the
// engine's check (engine/src/features/combine.cpp).
import type { CombineFeature } from "../types.ts";
import { distinctBodiesProblems } from "./parts.ts";
import { bodyRef, bodyRefs } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const combineRules = defineKind<CombineFeature>({
  type: "combine",
  refs: (feature): StepRef[] => [bodyRef("target", feature.target, true), ...bodyRefs("tools", feature.tools)],
  endsBodies: (feature) => (feature.keepTools ? [] : feature.tools),
  problems: (feature, check) => [
    ...distinctBodiesProblems("tools", feature.tools, check, feature.id),
    ...feature.tools.flatMap((tool, i) => (tool === feature.target ? [`${check.path}.tools[${i}] (${feature.id}) is the target body "${feature.target}"; a body cannot be combined with itself.`] : [])),
  ],
});
