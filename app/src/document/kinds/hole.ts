// The rules of the step kind "hole": holes cut into one body, simple, counterbored or countersunk, blind or through all.
// Where they go is a list of sketch points (or centres of circles) or one face with two distances from two of its edges; the body they are cut
// into is changed.
import type { HoleFeature } from "../types.ts";
import { bodyRef, edgeRef, faceRef, geomRefs } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

/** The angle of a cone (a drill point, a countersink) lies strictly between these (degrees); the twin of the engine's check (engine/src/features/hole_ops.cpp). */
export const MIN_CONE_ANGLE_DEG = 0;
export const MAX_CONE_ANGLE_DEG = 180;

const inCone = (angle: number): boolean => angle > MIN_CONE_ANGLE_DEG && angle < MAX_CONE_ANGLE_DEG;

/** How deep the cone of a countersink goes, from its diameter down to the diameter of the hole (mm). */
export function countersinkHeight(diameter: number, countersinkDiameter: number, angleDeg: number): number {
  return (countersinkDiameter - diameter) / 2 / Math.tan((angleDeg * Math.PI) / 360);
}

export const holeRules = defineKind<HoleFeature>({
  type: "hole",
  refs: (feature): StepRef[] => [
    ...(feature.placement.kind === "points"
      ? geomRefs("placement.points", feature.placement.points, "point")
      : [faceRef("placement.face", feature.placement.face), edgeRef("placement.edge1", feature.placement.edge1), edgeRef("placement.edge2", feature.placement.edge2)]),
    bodyRef("body", feature.body, true),
  ],
  fieldSigns: {
    diameter: "positive",
    depth: "positive",
    tipAngle: "positive",
    counterboreDiameter: "positive",
    counterboreDepth: "positive",
    countersinkDiameter: "positive",
    countersinkAngle: "positive",
    "thread.pitch": "positive",
    "thread.length": "positive",
  },
  // The twin of the engine's checks (engine/src/features/hole.cpp, hole_ops.cpp): one end, the fields of the type, the relations between the numbers.
  problems: (feature, check) => {
    const out: string[] = [];
    const at = `${check.path} (${feature.id})`;
    const bad = (field: string, text: string): void => {
      out.push(`${check.path}.${field} (${feature.id}) ${text}`);
    };
    if ((feature.depth !== undefined) === (feature.throughAll !== undefined)) {
      out.push(`${at} ${feature.depth ? "has both depth and throughAll" : "has neither depth nor throughAll"}; a hole has exactly one of them.`);
    }
    if (feature.placement.kind === "face") {
      const on = feature.placement;
      for (const [field, body] of [["face", on.face.body], ["edge1", on.edge1.body], ["edge2", on.edge2.body]] as const) {
        if (body !== feature.body) bad(`placement.${field}.body`, `is "${body}", but the hole is cut into body "${feature.body}"; the face and its edges belong to that body.`);
      }
      if (on.edge1.edge === on.edge2.edge) bad("placement.edge2", "is the same edge as edge1; two different edges fix the place of a hole.");
      for (const [field, q] of [["distance1", on.distance1], ["distance2", on.distance2]] as const) {
        if (q.value < 0) bad(`placement.${field}.value`, `is ${q.value} mm; a distance from an edge is at least 0.`);
      }
    }
    if (feature.throughAll !== undefined && feature.tipAngle !== undefined) bad("tipAngle", "is set on a hole through all; the drill point is only for a blind hole.");
    if (feature.tipAngle !== undefined && !inCone(feature.tipAngle.value)) bad("tipAngle.value", `is ${feature.tipAngle.value} degrees; a drill point needs an angle between 0 and 180 degrees.`);
    const bore = feature.holeType === "counterbore";
    const sink = feature.holeType === "countersink";
    for (const [field, present, wanted, owner] of [
      ["counterboreDiameter", feature.counterboreDiameter !== undefined, bore, "counterbore"],
      ["counterboreDepth", feature.counterboreDepth !== undefined, bore, "counterbore"],
      ["countersinkDiameter", feature.countersinkDiameter !== undefined, sink, "countersink"],
      ["countersinkAngle", feature.countersinkAngle !== undefined, sink, "countersink"],
    ] as const) {
      if (wanted && !present) bad(field, `is missing; a ${feature.holeType} hole needs it.`);
      if (!wanted && present) bad(field, `is only allowed with the hole type ${owner}, not with ${feature.holeType}.`);
    }
    const diameter = feature.diameter.value;
    const depth = feature.depth?.value;
    if (bore && feature.counterboreDiameter && feature.counterboreDepth) {
      if (!(feature.counterboreDiameter.value > diameter)) bad("counterboreDiameter.value", `is ${feature.counterboreDiameter.value} mm; it must be greater than the hole diameter ${diameter} mm.`);
      if (depth !== undefined && !(feature.counterboreDepth.value < depth)) bad("counterboreDepth.value", `is ${feature.counterboreDepth.value} mm; it must be less than the depth of the hole ${depth} mm.`);
    }
    if (sink && feature.countersinkDiameter && feature.countersinkAngle) {
      const d = feature.countersinkDiameter.value;
      const a = feature.countersinkAngle.value;
      if (!(d > diameter)) bad("countersinkDiameter.value", `is ${d} mm; it must be greater than the hole diameter ${diameter} mm.`);
      if (!inCone(a)) bad("countersinkAngle.value", `is ${a} degrees; a countersink needs an angle between 0 and 180 degrees.`);
      else if (depth !== undefined && d > diameter && !(countersinkHeight(diameter, d, a) < depth)) {
        bad("countersinkDiameter.value", `makes the countersink go ${countersinkHeight(diameter, d, a)} mm deep, which must be less than the depth of the hole ${depth} mm.`);
      }
    }
    if (feature.thread?.length !== undefined && depth !== undefined && feature.thread.length.value > depth) {
      bad("thread.length.value", `is ${feature.thread.length.value} mm, more than the depth ${depth} mm of the hole.`);
    }
    return out;
  },
});
