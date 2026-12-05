// The rules of the step kind "sketch": a set of points, lines, circles, dimensions and constraints on a plane. It makes no body and works
// on none, except through its plane (a face of a body) and its projections (edges, faces and bodies projected into it), which it cannot
// exist without. The geometry inside a sketch has its own rules (constraint-rules.ts, model-limits.ts, the sketch editors); this is
// only what the sketch refers to outside itself.
import type { ProjectionSource, SketchFeature } from "../types.ts";
import { bodyRef, edgeRef, faceRef, planeRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

function sourceRef(path: string, source: ProjectionSource): StepRef {
  if (source.kind === "bodyEdge") return edgeRef(`${path}.edge`, source.edge);
  if (source.kind === "bodyFace") return faceRef(`${path}.face`, source.face);
  return bodyRef(path, source.body);
}

export const sketchRules = defineKind<SketchFeature>({
  type: "sketch",
  refs: (feature) => [
    planeRef("plane", feature.plane),
    ...(feature.projections ?? []).flatMap((projection, i): StepRef[] => [
      { ref: "count", path: `projections[${i}].sources`, count: projection.sources.length, atLeast: 1, what: "sources" },
      ...projection.sources.map((source, j) => sourceRef(`projections[${i}].sources[${j}]`, source)),
    ]),
  ],
});
