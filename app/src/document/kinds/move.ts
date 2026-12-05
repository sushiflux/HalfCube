// The rules of the step kind "move": bodies moved by a vector, turned about an axis, moved from a point to a point, or by a free rigid motion.
// Without copy each body keeps its id and is changed in place; with copy the bodies stay and each gets a moved copy: bodies that no field names,
// which the components list as created by the step, one per object in the order of the objects (their names are <name>@<step>). The twin of the engine's
// check (engine/src/features/move.cpp).
import type { MoveFeature } from "../types.ts";
import { angleUnitProblems, distinctBodiesProblems, lengthUnitProblems, listedBodiesOf } from "./parts.ts";
import { bodyRefs, geomRef } from "./refs.ts";
import type { StepCheck, StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

/** A free move is a rigid motion as a 3 x 4 matrix in rows (a rotation and a translation): exactly this many numbers. */
export const MOVE_MATRIX_SIZE = 12;

/** How far the rotation part of a free move may be from orthonormal with determinant +1 (the engine's kRigidTolerance). */
export const RIGID_TOLERANCE = 1e-9;

/**
 * Why a 3 x 4 matrix is no rigid motion, or "" when it is one: the twin of the engine's rigidMatrixFault (features/transform_ops.cpp). A rigid
 * motion has 12 finite numbers, a rotation part (entries 0-2, 4-6, 8-10) whose rows are orthonormal and whose determinant is +1 (a determinant of
 * -1 is a mirror image, which a move never makes), each within RIGID_TOLERANCE.
 */
export function rigidMatrixFault(m: readonly number[]): string {
  if (m.length !== MOVE_MATRIX_SIZE) return `has ${m.length} numbers; a free move needs exactly ${MOVE_MATRIX_SIZE} (3 rows of 4).`;
  const bad = m.findIndex((v) => !Number.isFinite(v));
  if (bad >= 0) return `holds a number that is not finite (entry ${bad}).`;
  const r = (row: number, col: number): number => m[row * 4 + col]!;
  let worst = 0;
  for (let a = 0; a < 3; a += 1) {
    for (let b = 0; b < 3; b += 1) {
      let dot = 0;
      for (let k = 0; k < 3; k += 1) dot += r(a, k) * r(b, k);
      worst = Math.max(worst, Math.abs(dot - (a === b ? 1 : 0)));
    }
  }
  if (!(worst <= RIGID_TOLERANCE)) return `is no rigid motion: the 3 x 3 rotation part is not orthonormal (R times its transpose differs from the identity by ${worst}, allowed ${RIGID_TOLERANCE}).`;
  const det = r(0, 0) * (r(1, 1) * r(2, 2) - r(1, 2) * r(2, 1)) - r(0, 1) * (r(1, 0) * r(2, 2) - r(1, 2) * r(2, 0)) + r(0, 2) * (r(1, 0) * r(2, 1) - r(1, 1) * r(2, 0));
  if (!(Math.abs(det - 1) <= RIGID_TOLERANCE)) {
    return `is no rigid motion: the determinant of the rotation part is ${det}${det < 0 ? " (a mirror image); a free move turns and moves, it never mirrors." : "; it must be 1."}`;
  }
  return "";
}

/**
 * A step with copy makes one body per object: the components list exactly that many bodies as created by the step (the engine's check of a move or
 * an align). `label` is "Move" or "Align". The step without copy lists none (the generic check refuses a listed body no step creates).
 */
export function copyCountProblems(label: string, feature: { id: string; objects: readonly string[]; copy: boolean }, check: StepCheck): string[] {
  if (!feature.copy) return [];
  const listed = listedBodiesOf(feature.id, check.doc.components);
  if (listed.length === feature.objects.length) return [];
  return [`${check.path} (${feature.id}): ${label} ${feature.id} copies ${feature.objects.length} bodies, but the components list ${listed.length} bodies created by it (${listed.join(", ")}).`];
}

export const moveRules = defineKind<MoveFeature>({
  type: "move",
  refs: (feature): StepRef[] => {
    const t = feature.transform;
    return [
      // With copy the objects are read and their copies are moved; without it the objects themselves change.
      ...bodyRefs("objects", feature.objects, !feature.copy),
      ...(t.kind === "rotate" ? [geomRef("transform.axis", t.axis, "axis")] : []),
      ...(t.kind === "pointToPoint" ? [geomRef("transform.from", t.from, "point"), geomRef("transform.to", t.to, "point")] : []),
    ];
  },
  makesListedBodies: (feature) => feature.copy,
  problems: (feature, check) => {
    const out = distinctBodiesProblems("objects", feature.objects, check, feature.id);
    const t = feature.transform;
    if (t.kind === "translate") {
      for (const axis of ["x", "y", "z"] as const) out.push(...lengthUnitProblems(t.vector[axis], `transform.vector.${axis}`, check, feature.id));
    } else if (t.kind === "rotate") {
      out.push(...angleUnitProblems(t.angle, "transform.angle", check, feature.id));
    } else if (t.kind === "free") {
      const fault = rigidMatrixFault(t.matrix);
      if (fault !== "") out.push(`${check.path}.transform.matrix (${feature.id}) ${fault}`);
    }
    out.push(...copyCountProblems("Move", feature, check));
    return out;
  },
});
