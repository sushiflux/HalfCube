// The rules of the step kind "fillet": edges of one body rounded, in sets that each have their own radius. The body keeps its id
// and is changed in place; the edges are only named by their persistent names. The twin of the engine's check (engine/src/features/fillet.cpp).
import type { FilletFeature } from "../types.ts";
import { edgeParts, lengthUnitProblems, partsOfOneBodyProblems } from "./parts.ts";
import { edgeRefs } from "./refs.ts";
import type { StepCheck, StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

/**
 * The smallest radius (mm) the engine rounds with: the twin of kMinRadiusMm in engine/src/features/fillet.cpp. A smaller value is a bad document for the
 * engine, so the document check, the form and the commands refuse it before it is sent.
 */
export const MIN_FILLET_RADIUS_MM = 1e-3;

function filletProblems(f: FilletFeature, check: StepCheck): string[] {
  const out: string[] = [];
  // All sets round edges of the body of the first edge of the first set (the engine's rule); an edge belongs to one set only.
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
    // Every radius of the set: the unit, and at least the smallest radius the engine rounds with (0 and below included, like the engine's own check).
    const radius = (q: FilletFeature["sets"][number]["radius"], field: string) => {
      out.push(...lengthUnitProblems(q, field, check, f.id));
      if (!(q.value >= MIN_FILLET_RADIUS_MM)) out.push(`${check.path}.${field}.value (${f.id}) is ${q.value} mm; a fillet needs a radius of at least ${MIN_FILLET_RADIUS_MM} mm.`);
    };
    radius(set.radius, `${at}.radius`);
    const variable = set.variable;
    if (variable?.kind === "linear") radius(variable.end, `${at}.variable.end`);
    if (variable?.kind === "points") {
      if (variable.points.length === 0) out.push(`${check.path}.${at}.variable.points (${f.id}) is empty; a radius by points needs at least one.`);
      variable.points.forEach((p, k) => {
        radius(p.radius, `${at}.variable.points[${k}].radius`);
        if (!(Number.isFinite(p.at) && p.at >= 0 && p.at <= 1)) {
          out.push(`${check.path}.${at}.variable.points[${k}].at (${f.id}) is ${p.at}; a point lies along the chain from 0 (its start) to 1 (its end).`);
        }
        if (k > 0 && !(p.at > variable.points[k - 1]!.at)) {
          out.push(`${check.path}.${at}.variable.points[${k}].at (${f.id}) is not after the point before it; the points go along the chain in order.`);
        }
      });
    }
  });
  return out;
}

export const filletRules = defineKind<FilletFeature>({
  type: "fillet",
  refs: (feature): StepRef[] => [
    { ref: "count", path: "sets", count: feature.sets.length, atLeast: 1, what: "sets of edges" },
    ...feature.sets.flatMap((set, i) => edgeRefs(`sets[${i}].edges`, set.edges, true)),
  ],
  fieldSigns: { "sets.*.radius": "positive", "sets.*.variable.end": "positive", "sets.*.variable.points.*.radius": "positive" },
  problems: filletProblems,
});
