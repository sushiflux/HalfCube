// The rules of the step kind "scale": bodies scaled about a point, evenly or by one factor per axis. Each body keeps its id and
// is changed in place. The twin of the engine's check (engine/src/features/scale.cpp).
import type { ScaleFeature } from "../types.ts";
import { distinctBodiesProblems } from "./parts.ts";
import { bodyRefs, geomRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

/**
 * The smallest scale factor the engine takes: the twin of kMinScaleFactor in engine/src/features/scale.cpp. A smaller one (and 0 or a negative
 * one, which would mirror the body) is a bad document for the engine, so the document check, the form and the commands refuse it before it is sent.
 */
export const MIN_SCALE_FACTOR = 1e-6;

export const scaleRules = defineKind<ScaleFeature>({
  type: "scale",
  refs: (feature): StepRef[] => [...bodyRefs("bodies", feature.bodies, true), geomRef("point", feature.point, "point")],
  fieldSigns: { factor: "positive", "factors.x": "positive", "factors.y": "positive", "factors.z": "positive" },
  problems: (feature, check) => {
    const out = distinctBodiesProblems("bodies", feature.bodies, check, feature.id);
    // Exactly one of the two ways to say the factor.
    if ((feature.factor !== undefined) === (feature.factors !== undefined)) {
      out.push(`${check.path} (${feature.id}) has ${feature.factor ? "both factor and factors" : "neither factor nor factors"}; a scale step has exactly one of them.`);
    }
    // Every factor is at least the smallest the engine takes (a NaN is below it, like in the engine's check).
    const factors: [string, number][] = [];
    if (feature.factor) factors.push(["factor", feature.factor.value]);
    if (feature.factors) factors.push(["factors.x", feature.factors.x.value], ["factors.y", feature.factors.y.value], ["factors.z", feature.factors.z.value]);
    for (const [path, value] of factors) {
      if (!(value >= MIN_SCALE_FACTOR)) out.push(`${check.path}.${path}.value (${feature.id}) is ${value}; a scale factor is greater than 0 (at least ${MIN_SCALE_FACTOR}).`);
    }
    return out;
  },
});
