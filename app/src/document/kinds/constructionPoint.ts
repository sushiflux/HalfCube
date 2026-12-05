// The rules of the step kind "constructionPoint": a point later steps can use. No body; its point is what the engine reports in
// StepStatus.datum (the point at a vertex of a body).
import type { ConstructionPointFeature } from "../types.ts";
import { vertexRef } from "./refs.ts";
import { defineKind } from "./types.ts";

export const constructionPointRules = defineKind<ConstructionPointFeature>({
  type: "constructionPoint",
  refs: (feature) => [vertexRef("definition.vertex", feature.definition.vertex)],
});
