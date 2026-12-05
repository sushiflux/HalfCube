// The rules of the step kind "chamfer": edges of one body cut off, in sets that each have their own kind and distances. The
// body keeps its id and is changed in place. The twin of the engine's check (engine/src/features/chamfer.cpp, ChamferKind::check).
import type { ChamferFeature } from "../types.ts";
import { angleUnitProblems, edgeParts, lengthUnitProblems, partsOfOneBodyProblems } from "./parts.ts";
import { edgeRefs } from "./refs.ts";
import type { StepCheck, StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

/**
 * The shortest distance (mm) the engine chamfers: the twin of kMinDistanceMm in engine/src/features/chamfer.cpp. A smaller value is a bad document
 * for the engine (the kernel's own tolerance is 1e-7 mm), so the document check, the form and the commands refuse it before it is sent.
 */
export const MIN_CHAMFER_MM = 1e-3;

/** The chamfer face stands at an angle to the first face that is greater than 0 and less than this (degrees). */
export const MAX_CHAMFER_ANGLE_DEG = 90;

function chamferProblems(f: ChamferFeature, check: StepCheck): string[] {
  const out: string[] = [];
  // All sets cut edges of the body of the first edge of the first set (the engine's rule); an edge belongs to one set only.
  const body = f.sets[0]?.edges[0]?.body;
  const seen = new Set<string>();
  f.sets.forEach((set, i) => {
    const at = `sets[${i}]`;
    out.push(...partsOfOneBodyProblems(`${at}.edges`, edgeParts(set.edges), check, f.id, body));
    const own = new Set<string>();
    for (const e of set.edges) {
      const key = JSON.stringify([e.body, e.edge]);
      if (seen.has(key) && !own.has(key)) out.push(`${check.path}.${at}.edges (${f.id}) names the edge "${e.edge}" that another set names; an edge belongs to one set.`);
      own.add(key);
    }
    for (const key of own) seen.add(key);
    out.push(...lengthUnitProblems(set.distance, `${at}.distance`, check, f.id));
    // Each kind of chamfer has exactly its own values: a second distance for twoDistances, an angle for distanceAngle.
    const two = set.kind === "twoDistances";
    const angle = set.kind === "distanceAngle";
    if (two !== (set.distance2 !== undefined)) {
      out.push(`${check.path}.${at}.distance2 (${f.id}) ${two ? "is missing; a chamfer with two distances needs it." : "is only allowed with the kind twoDistances."}`);
    }
    if (angle !== (set.angle !== undefined)) {
      out.push(`${check.path}.${at}.angle (${f.id}) ${angle ? "is missing; a chamfer with a distance and an angle needs it." : "is only allowed with the kind distanceAngle."}`);
    }
    // Only the two kinds with a first face can be flipped.
    if (set.flip === true && !two && !angle) {
      out.push(`${check.path}.${at}.flip (${f.id}) is only allowed with the kinds twoDistances and distanceAngle; an equal chamfer has no first face.`);
    }
    if (set.distance2) out.push(...lengthUnitProblems(set.distance2, `${at}.distance2`, check, f.id));
    if (set.angle) out.push(...angleUnitProblems(set.angle, `${at}.angle`, check, f.id));
    // The shortest distance the engine chamfers (a distance of 0 or below is below it, like the engine's own check).
    for (const [field, q] of [["distance", set.distance], ["distance2", set.distance2]] as const) {
      if (q && q.unit === "mm" && !(q.value >= MIN_CHAMFER_MM)) {
        out.push(`${check.path}.${at}.${field}.value (${f.id}) is ${q.value} mm; a chamfer needs a distance of at least ${MIN_CHAMFER_MM} mm.`);
      }
    }
    if (set.angle && set.angle.unit === "deg" && !(set.angle.value > 0 && set.angle.value < MAX_CHAMFER_ANGLE_DEG)) {
      out.push(`${check.path}.${at}.angle.value (${f.id}) is ${set.angle.value} degrees; the chamfer face stands at an angle greater than 0 and less than ${MAX_CHAMFER_ANGLE_DEG} degrees to the first face.`);
    }
  });
  return out;
}

export const chamferRules = defineKind<ChamferFeature>({
  type: "chamfer",
  refs: (feature): StepRef[] => [
    { ref: "count", path: "sets", count: feature.sets.length, atLeast: 1, what: "sets of edges" },
    ...feature.sets.flatMap((set, i) => edgeRefs(`sets[${i}].edges`, set.edges, true)),
  ],
  fieldSigns: { "sets.*.distance": "positive", "sets.*.distance2": "positive", "sets.*.angle": "positive" },
  problems: chamferProblems,
});
