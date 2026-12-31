// Problem codes whose words differ by the problem's values: the engine reports one code for several causes (thread_not_cylinder: no cylinder,
// the wrong side, an offset past the face) and tells them apart by the values it sends. The code's own text (model.problem.<code>) is the case
// without such values; every other case has a text of its own at model.problem.<code>_<case>, which the kind brings in its file of
// i18n/de/problem and i18n/en/problem. Kept apart from texts.ts so a kind adds its rule here without touching the text code.
import type { Problem } from "../engine/generated/protocol.ts";
import type { MessageKey } from "../i18n/types.ts";

/** The key of the text for a problem, or null when its code's own text is the one to use. */
export type ProblemVariant = (problem: Problem) => MessageKey | null;

/**
 * protocol Problem.reason of reference_unsuitable: why a reference that was found does not fit what the step needs (an axis turned out of the plane, a
 * path with a gap or a branch, curves that are no wall). the files i18n/de/problem/reference.ts and i18n/en/problem/reference.ts have a text for each; tests/unit/model/reference-reasons.test.ts holds
 * them to the protocol. Every other reason of the protocol belongs to datum_degenerate.
 */
export const REFERENCE_REASONS = [
  "revolve_axis_tilted",
  "chain_empty",
  "chain_gap",
  "chain_branch",
  "chain_curve_twice",
  "chain_closed_with_others",
  "chain_closed",
  "chain_not_connected",
  "chain_join_failed",
  "curve_no_length",
  "curves_not_planar",
  "curves_in_line",
  "curves_two_sketches",
  "projected_curve_gone",
  "curve3d_pieces",
  "curve3d_separate",
  "curve3d_points_coincide",
] as const;
export type ReferenceReason = (typeof REFERENCE_REASONS)[number];

/**
 * protocol Problem.reason of curve3d_empty: why a 3D curve came out empty (i18n/de/problem/curve3d.ts and en/problem/curve3d.ts have a text for each;
 * tests/unit/model/curve3d-reasons.test.ts holds them to the protocol).
 */
export const CURVE3D_EMPTY_REASONS = ["surfaces_miss", "projection_misses"] as const;
export type Curve3dEmptyReason = (typeof CURVE3D_EMPTY_REASONS)[number];

/**
 * protocol Problem.reason of fillet_failed: what the engine found to stop a set of edges from being rounded (i18n/de/problem/fillet.ts and
 * en/problem/fillet.ts have a text for each; tests/unit/model/fillet-reasons.test.ts holds them to the protocol).
 */
export const FILLET_REASONS = ["fillet_narrow", "fillet_edge", "fillet_edges_together", "fillet_gap"] as const;
export type FilletReason = (typeof FILLET_REASONS)[number];
type DatumReason = Exclude<NonNullable<Problem["reason"]>, ReferenceReason | Curve3dEmptyReason | FilletReason>;

/** The reason of a problem when it is one of reference_unsuitable's (the engine may name a cause this version does not know yet: then none). */
export function referenceReasonOf(problem: Pick<Problem, "code" | "reason">): ReferenceReason | null {
  return problem.code === "reference_unsuitable" && problem.reason !== undefined && (REFERENCE_REASONS as readonly string[]).includes(problem.reason) ? (problem.reason as ReferenceReason) : null;
}

/**
 * The words for a sketch on a sheet of a drawing that holds what a sheet cannot store (model/sheet-sketch.ts makes these problems, the engine never does), by the values: too many
 * points and curves, too many constraints, no room for another edge on the sheet or in the drawing, a formula, a point beyond the largest paper, anything else.
 */
const sheetSketchWords = ({ code, values }: Pick<Problem, "code" | "values">): MessageKey | null => {
  if (code === "extent_exceeded") return values?.["sheet"] === undefined ? null : "model.problem.sheet_sketch_extent";
  if (code !== "sketch_unsupported" || !values) return null;
  if (values["sheetElements"] !== undefined) return "model.problem.sheet_sketch_elements";
  if (values["sheetConstraints"] !== undefined) return "model.problem.sheet_sketch_constraints";
  if (values["sheetReferences"] !== undefined) return "model.problem.sheet_sketch_sheet_full";
  if (values["drawingReferences"] !== undefined) return "model.problem.sheet_sketch_drawing_full";
  if (values["sheetFormula"] !== undefined) return "model.problem.sheet_sketch_formula";
  return values["sheet"] === undefined ? null : "model.problem.sheet_sketch_other";
};

export const isSheetSketchProblem = (problem: Pick<Problem, "code" | "values">): boolean => sheetSketchWords(problem) !== null;

export const PROBLEM_VARIANTS: Readonly<Partial<Record<Problem["code"], ProblemVariant>>> = {
  // protocol Problem.reason: the cause of a construction step that cannot make its plane, axis or point (i18n/*/problem/datum.ts has a text for every
  // reason, tests/unit/model/datum-reasons.test.ts holds them to the protocol). No reason (a cause the engine does not name): the general sentence.
  datum_degenerate: ({ reason }) => (reason === undefined ? null : `model.problem.datum_degenerate_${reason as DatumReason}`),
  // The cause of a reference that does not fit (see REFERENCE_REASONS). No reason, or one of another code's: the general sentence.
  reference_unsuitable: (problem) => {
    const reason = referenceReasonOf(problem);
    return reason === null ? null : `model.problem.reference_unsuitable_${reason}`;
  },
  // The cause of a 3D curve that came out empty (see CURVE3D_EMPTY_REASONS). No reason, or one this version does not know: the general sentence.
  curve3d_empty: ({ reason }) =>
    reason !== undefined && (CURVE3D_EMPTY_REASONS as readonly string[]).includes(reason) ? `model.problem.curve3d_empty_${reason as Curve3dEmptyReason}` : null,
  // The cause of a set of edges that cannot be rounded (see FILLET_REASONS). No reason, or one this version does not know: the general sentence.
  fillet_failed: ({ reason }) =>
    reason !== undefined && (FILLET_REASONS as readonly string[]).includes(reason) ? `model.problem.fillet_failed_${reason as FilletReason}` : null,
  // The engine gave up a solve that would have taken too long (`stopped`); without it the solver found no solution.
  sketch_unsolvable: ({ values }) => (values?.["stopped"] === undefined ? null : "model.problem.sketch_unsolvable_stopped"),
  sketch_unsupported: sheetSketchWords,
  extent_exceeded: sheetSketchWords,
  // A mesh step fails with it, and the numbers, when all meshes together have too many triangles.
  kernel_failed: ({ values }) => (values?.["meshTriangles"] === undefined ? null : "model.problem.mesh_too_many"),
  // protocol/parts/solid/thread.json: `faceLength` and `offset` (the offset reaches past the face), `internal` 1 (the face is now the wall of a
  // hole) or 0 (it is now the outside), no values (the face is no cylinder).
  thread_not_cylinder: ({ values }) => {
    if (values?.["faceLength"] !== undefined) return "model.problem.thread_not_cylinder_offset";
    if (values?.["internal"] === undefined) return null;
    return values["internal"] === 1 ? "model.problem.thread_not_cylinder_inner" : "model.problem.thread_not_cylinder_outer";
  },
  // The same part: `allowed` (the pitch leaves no core; the largest pitch), otherwise the face does not fit the size.
  thread_size_mismatch: ({ values }) => (values?.["allowed"] === undefined ? null : "model.problem.thread_size_mismatch_pitch"),
};

/** The key of the text a problem is shown with. */
export function problemKey(problem: Problem): MessageKey {
  return PROBLEM_VARIANTS[problem.code]?.(problem) ?? `model.problem.${problem.code}`;
}
