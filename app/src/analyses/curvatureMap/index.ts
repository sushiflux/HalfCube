// The analysis kind "curvatureMap": the faces coloured by their Gaussian, mean or maximum curvature, with a colour bar.
import { number, object, oneOf, optional } from "../../commands/params.ts";
import { autoRange, curvatureValue, effectiveRange, isSequential, type ValueRange } from "../../viewport/analysis-math.ts";
import type { SurfaceAnalysis } from "../../model/analysis-service.ts";
import { accuracyParam, showEdgesParam } from "../common/params.ts";
import { facePick } from "../common/picks.ts";
import { activeComponent } from "../common/start.ts";
import { buildSurfaces, surfaceWants, vertexWeights, type Painted } from "../common/surfaces.ts";
import { defineAnalysis } from "../descriptor.ts";
import type { AnalysisOf } from "../types.ts";
import { DEFAULT_MANUAL_BOUND } from "./rules.ts";

type Entry = AnalysisOf<"curvatureMap">;

const rangeParam = object({ mode: oneOf(["auto", "manual"] as const), min: number(), max: number() }, { description: "The values the colour bar spans; min is less than max." });

/** The colours of every body of the entry: the value per point, and one range common to all bodies. */
function paint(entry: Entry, answers: readonly SurfaceAnalysis[]): Painted {
  const sequential = isSequential(entry.curvature);
  const values = answers.map((answer) => valuesOf(entry, answer));
  const range = entry.range.mode === "manual" ? effectiveRange(entry.curvature, entry.range.min, entry.range.max) : commonRange(entry, answers, values, sequential);
  return { looks: values.map((v) => ({ kind: "curvature", values: v, range, sequential })), range };
}

function valuesOf(entry: Entry, { k1, k2 }: SurfaceAnalysis): Float32Array {
  const values = new Float32Array(k1.length);
  for (let i = 0; i < values.length; i++) values[i] = curvatureValue(entry.curvature, k1[i]!, k2[i]!);
  return values;
}

/** The automatic range: the values of all bodies together, each weighted with the area it stands for. */
function commonRange(entry: Entry, answers: readonly SurfaceAnalysis[], values: readonly Float32Array[], sequential: boolean): ValueRange {
  const all = new Float32Array(values.reduce((n, v) => n + v.length, 0));
  const weights = new Float32Array(all.length);
  let at = 0;
  answers.forEach((answer, i) => {
    all.set(values[i]!, at);
    weights.set(vertexWeights(answer.positions, answer.indices), at);
    at += values[i]!.length;
  });
  return autoRange(all, weights, sequential, DEFAULT_MANUAL_BOUND[entry.curvature]);
}

export default defineAnalysis<"curvatureMap">({
  kind: "curvatureMap",
  glyph: "fnCurvatureMap",
  settings: {
    curvature: optional(oneOf(["gaussian", "mean", "max"] as const)),
    range: optional(rangeParam),
    accuracy: accuracyParam,
    showEdges: showEdgesParam,
  },
  startTarget: activeComponent,
  picks: { faces: facePick() },
  needsFaces: true,
  plan: surfaceWants,
  build: (ctx, entry) => buildSurfaces(ctx, entry, { paint: (parts) => paint(entry, parts.map((p) => p.answer)) }),
});
