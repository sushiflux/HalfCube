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
] as const;
export type ReferenceReason = (typeof REFERENCE_REASONS)[number];
type DatumReason = Exclude<NonNullable<Problem["reason"]>, ReferenceReason>;

/** The reason of a problem when it is one of reference_unsuitable's (the engine may name a cause this version does not know yet: then none). */
export function referenceReasonOf(problem: Pick<Problem, "code" | "reason">): ReferenceReason | null {
  return problem.code === "reference_unsuitable" && problem.reason !== undefined && (REFERENCE_REASONS as readonly string[]).includes(problem.reason) ? (problem.reason as ReferenceReason) : null;
}

export const PROBLEM_VARIANTS: Readonly<Partial<Record<Problem["code"], ProblemVariant>>> = {
  // protocol Problem.reason: the cause of a construction step that cannot make its plane, axis or point (i18n/*/problem/datum.ts has a text for every
  // reason, tests/unit/model/datum-reasons.test.ts holds them to the protocol). No reason (a cause the engine does not name): the general sentence.
  datum_degenerate: ({ reason }) => (reason === undefined ? null : `model.problem.datum_degenerate_${reason as DatumReason}`),
  // The cause of a reference that does not fit (see REFERENCE_REASONS). No reason, or one of another code's: the general sentence.
  reference_unsuitable: (problem) => {
    const reason = referenceReasonOf(problem);
    return reason === null ? null : `model.problem.reference_unsuitable_${reason}`;
  },
  // A mesh step fails with it, and the numbers, when all meshes together have too many triangles.
  kernel_failed: ({ values }) => (values?.["meshTriangles"] === undefined ? null : "model.problem.mesh_too_many"),
  // protocol/parts/solid/thread.json: `faceLength` and `offset` (the offset reaches past the face), `internal` 1 (the face is now the wall of a
  // hole) or 0 (it is now the outside), no values (the face is no cylinder).
  thread_not_cylinder: ({ values }) => {
    if (values?.["faceLength"] !== undefined) return "model.problem.thread_not_cylinder_offset";
    if (values?.["internal"] === undefined) return null;
    return values["internal"] === 1 ? "model.problem.thread_not_cylinder_inner" : "model.problem.thread_not_cylinder_outer";
  },
};

/** The key of the text a problem is shown with. */
export function problemKey(problem: Problem): MessageKey {
  return PROBLEM_VARIANTS[problem.code]?.(problem) ?? `model.problem.${problem.code}`;
}
