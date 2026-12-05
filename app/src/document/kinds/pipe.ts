// The rules of the step kind "pipe": a cross-section of the given size swept along a path chain, solid or hollow.
// The wall belongs to a hollow pipe and only to it, and must leave the hollow space open: less than half of the size, for a triangular
// section less than the radius of its inscribed circle (the twin of engine/src/features/pipe_ops.hpp, wallLimit).
import type { PipeFeature } from "../types.ts";
import { geomRefs } from "./refs.ts";
import { defineKind } from "./types.ts";

export type PipeSection = PipeFeature["section"];

/** The wall that leaves no hollow space (mm): a hollow pipe's wall is strictly less than this. */
export function pipeWallLimit(section: PipeSection, size: number): number {
  return section === "triangular" ? size / (2 * Math.sqrt(3)) : size / 2;
}

export const pipeRules = defineKind<PipeFeature>({
  type: "pipe",
  refs: (feature) => geomRefs("path", feature.path, "curve"),
  operation: (feature) => feature,
  fieldSigns: { sectionSize: "positive", wall: "positive" },
  problems: (feature, check) => {
    if (feature.hollow !== (feature.wall !== undefined)) return [`${check.path}.wall (${feature.id}) belongs to a hollow pipe and only to it.`];
    if (feature.wall !== undefined && feature.sectionSize.value > 0 && feature.wall.value > 0) {
      const limit = pipeWallLimit(feature.section, feature.sectionSize.value);
      if (!(feature.wall.value < limit)) {
        return [`${check.path}.wall (${feature.id}) is ${feature.wall.value} mm; the wall of a ${feature.section} section of ${feature.sectionSize.value} mm must be less than ${limit} mm so that the hollow space stays open.`];
      }
    }
    return [];
  },
});
