// The rules of the step kind "extrude": a closed sketch region (or several regions of one sketch) or a planar body face pulled into a solid,
// as a new body, joined into an existing one, cut from bodies or intersected with them. The extrusion has exactly one input (`profile` or
// `face`; the JSON Schema cannot say "exactly one of", so it is a rule here, like the rules of views.ts and start-view.ts; the engine checks the
// same and answers bad_document). Face inputs came later than profiles: every older document has `profile`, and an older program refuses a
// document with `face` (its schema has no such field), which is the intended reaction to a newer file.
//
// operation "newBody" makes the body named by `body` (created by this step); "join" fuses the extruded part into the body named by `body`,
// "cut" and "intersect" work on `body` and every body of `moreTargets`; each target must be made by an earlier step. A face input names a
// body that an earlier step created as well: the face is looked up on that body as it is just before this step. A sketch region names a
// sketch step earlier in the timeline.
//
// The fields are for a sketch
// input; the engine's checkExtended (engine/src/features/extrude.cpp) states the same rules, which is why they read alike.
import { MAX_EXTRUDE_REGIONS } from "../../engine/generated/protocol.ts";
import type { ExtrudeFeature, Quantity } from "../types.ts";
import { faceRef, geomRef, profileRef } from "./refs.ts";
import { defineKind } from "./types.ts";

/** The most regions one extrusion takes, the first one included; the protocol holds the number for the engine and the app. */
export { MAX_EXTRUDE_REGIONS };

const angleProblems = (q: Quantity | undefined, field: string, feature: ExtrudeFeature, path: string): string[] => {
  if (!q) return [];
  const at = `${path}.${field} (${feature.id})`;
  if (q.unit !== "deg") return [`${at} is an angle and needs the unit deg, got ${q.unit}.`];
  if (!(Math.abs(q.value) < 90)) return [`${at}.value is ${q.value} degrees; a taper is between -90 and 90 degrees, both excluded.`];
  return [];
};

export const extrudeRules = defineKind<ExtrudeFeature>({
  type: "extrude",
  refs: (feature) => [
    ...(feature.profile ? [profileRef("profile", feature.profile)] : []),
    // The further regions are regions of the sketch of `profile`.
    ...(feature.profile && feature.regions ? feature.regions.map((region, i) => profileRef(`regions[${i}]`, { sketch: feature.profile!.sketch, region })) : []),
    ...(feature.face ? [faceRef("face", feature.face)] : []),
    ...(feature.toObject ? [geomRef("toObject", feature.toObject, "plane")] : []),
  ],
  operation: (feature) => feature,
  lenientNewBody: true,
  // The distance may be negative (against the normal) but never 0; the second side is a length against it.
  fieldSigns: { distance: "nonZero", distance2: "positive" },
  problems: (feature, check) => {
    const out: string[] = [];
    const hasProfile = feature.profile !== undefined;
    const hasFace = feature.face !== undefined;
    if (hasProfile === hasFace) {
      out.push(
        hasProfile
          ? `${check.path} (${feature.id}) has both profile and face; an extrusion starts from exactly one of them.`
          : `${check.path} (${feature.id}) has neither profile nor face; an extrusion needs a sketch region or a body face to start from.`,
      );
      return out;
    }
    const at = `${check.path} (${feature.id})`;
    out.push(...angleProblems(feature.taper, "taper", feature, check.path), ...angleProblems(feature.taper2, "taper2", feature, check.path));
    if (hasFace) {
      for (const field of ["taper", "taper2", "distance2", "startOffset", "regions", "toObject"] as const) {
        if (feature[field] !== undefined) out.push(`${check.path}.${field} (${feature.id}) is for an extrusion of a sketch region; a face input has none of taper, taper2, distance2, startOffset, regions and toObject.`);
      }
      if (feature.extent === "twoSides" || feature.extent === "toObject") out.push(`${at}.extent is ${feature.extent}, which an extrusion of a sketch region has; a face input is oneSide or symmetric.`);
    }
    if (feature.extent === "twoSides") {
      if (!feature.distance2) out.push(`${at}.distance2 is missing; an extrusion to two sides needs the length of the second side.`);
    } else {
      if (feature.distance2) out.push(`${check.path}.distance2 (${feature.id}) is only allowed with the extent twoSides, not with ${feature.extent}.`);
      if (feature.taper2) out.push(`${check.path}.taper2 (${feature.id}) is only allowed with the extent twoSides, not with ${feature.extent}.`);
    }
    if (feature.extent === "toObject") {
      if (!feature.toObject) out.push(`${at}.toObject is missing; an extrusion up to an object needs the plane or face it runs up to.`);
    } else if (feature.toObject) {
      out.push(`${check.path}.toObject (${feature.id}) is only allowed with the extent toObject, not with ${feature.extent}.`);
    }
    if (feature.regions) {
      if (feature.regions.length + 1 > MAX_EXTRUDE_REGIONS) out.push(`${check.path}.regions (${feature.id}) has ${feature.regions.length} entries; an extrusion takes at most ${MAX_EXTRUDE_REGIONS} regions.`);
      const seen = new Set<string>(feature.profile ? [feature.profile.region] : []);
      feature.regions.forEach((region, i) => {
        if (region === "") out.push(`${check.path}.regions[${i}] (${feature.id}) is empty; a region is named by its key.`);
        else if (seen.has(region)) out.push(`${check.path}.regions[${i}] (${feature.id}) names the region "${region}" twice (or the region of profile); each region is extruded once.`);
        seen.add(region);
      });
    }
    return out;
  },
});
