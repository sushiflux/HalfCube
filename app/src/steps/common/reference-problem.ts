// What a failed preview or OK says about a chosen reference, so a dialog tells the cases apart the way the revolve dialog does for its axis
// (revolve-messages.ts, axisProblemOf):
//   - lost: the reference is gone at this point of the timeline (reference_lost); its field says so and offers to choose again;
//   - ambiguous: an earlier step cut it into pieces and the engine does not guess which one is meant (reference_ambiguous); its field too;
//   - unsuitable: the reference is there but does not fit what the step needs (reference_unsuitable, or face_not_planar where a plane is
//     wanted). Nothing is lost, so the field stays normal and the message line says once what is wrong.
// An earlier step that ended a body (body_ended: a remove took it out, or a combine used it up as a tool) takes away everything that stands on that
// body: the objects chosen as bodies and the faces, edges and points on it. Those fields are lost as well, and the engine names the body and the step
// that ended it (refs: the body, then the step) rather than a field, so the field is found by the body it stands on.
// The engine's reasons for "unsuitable" live only in its English message text; the dialogs read the code and the fields of the problem,
// never that text, so their words say what the reference must be rather than claim a reason the fields do not prove.
import { geomRefBodies, geomRefNeeds } from "../../document/kinds/geom-ref.ts";
import { creatorLookup } from "../../document/kinds/refs.ts";
import type { GeomRef, HalfCubeDocument } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";

export type ReferenceProblem = "lost" | "ambiguous" | "unsuitable";

/** The body and the step that ended it, from the refs of body_ended (the body, then the step); null for any other problem or when a ref is missing. */
export function endedBodyOf(problem: Pick<Problem, "code" | "refs"> | null | undefined): { body: string; step: string } | null {
  if (problem?.code !== "body_ended") return null;
  const [body, step] = problem.refs ?? [];
  return body !== undefined && step !== undefined ? { body, step } : null;
}

/** Whether the problem says that an earlier step ended one of these bodies (body_ended). */
export function namesEndedBody(problem: Pick<Problem, "code" | "refs"> | null | undefined, bodies: readonly string[]): boolean {
  const ended = endedBodyOf(problem);
  return ended !== null && bodies.includes(ended.body);
}

/** The problem of a failed preview or OK; null for any other failure (the engine broke, the document did not read) or none. */
export function failedProblem(failure: { kind: string; problem?: Problem } | null | undefined): Problem | null {
  return (failure?.kind === "preview" || failure?.kind === "rejected") && failure.problem ? failure.problem : null;
}

/**
 * Which of the three cases a problem is; null when it is about no reference. `unsuitable` lists the codes that mean "there, but it does not
 * fit" for this field (reference_unsuitable by default; a plane field adds face_not_planar). `bodies` are the bodies the field's references stand
 * on: when an earlier step ended one of them (body_ended) the field is lost.
 */
export function referenceProblemOf(problem: Pick<Problem, "code" | "refs"> | null, unsuitable: readonly string[] = ["reference_unsuitable"], bodies: readonly string[] = []): ReferenceProblem | null {
  if (problem === null) return null;
  if (namesEndedBody(problem, bodies)) return "lost";
  if (problem.code === "reference_lost") return "lost";
  if (problem.code === "reference_ambiguous") return "ambiguous";
  return unsuitable.includes(problem.code) ? "unsuitable" : null;
}

/**
 * Whether a failed earlier step the engine names (upstream_failed) is what the chosen objects of a mirror or pattern stand on: a chosen step
 * itself, or the step that makes a chosen body. For a body the engine names that step, not the body (features/replicate.cpp: "copies body
 * b1, which its step f2 did not build" with refs [f2]), so the body's creator is looked up in the document. A body that an earlier step ended
 * (body_ended) is named itself.
 */
export function namesObjectSteps(problem: Pick<Problem, "code" | "refs"> | null, objects: readonly string[], doc: Pick<HalfCubeDocument, "components">): boolean {
  if (namesEndedBody(problem, objects)) return true;
  if (problem?.code !== "upstream_failed") return false;
  const creatorOf = creatorLookup(doc.components);
  const steps = new Set(objects.flatMap((o) => [o, creatorOf(o)]).filter((s): s is string => s !== undefined));
  return (problem.refs ?? []).some((r) => steps.has(r));
}

/** The bodies the chosen references stand on (the body of a face, edge or corner; none for the origin, a sketch or a construction step). */
export const bodiesOfRefs = (refs: readonly (GeomRef | null | undefined)[]): string[] => refs.flatMap((ref) => (ref ? geomRefBodies(ref) : []));

/**
 * Whether a failed earlier step the engine names (upstream_failed) is one a chosen reference cannot exist without (geomRefNeeds), or whether an
 * earlier step ended the body a chosen reference stands on (body_ended).
 */
export function namesReferenceSteps(problem: Pick<Problem, "code" | "refs"> | null, refs: readonly (GeomRef | null | undefined)[], doc: Pick<HalfCubeDocument, "components">): boolean {
  if (namesEndedBody(problem, bodiesOfRefs(refs))) return true;
  if (problem?.code !== "upstream_failed") return false;
  const creatorOf = creatorLookup(doc.components);
  const steps = new Set(refs.flatMap((ref) => (ref ? geomRefNeeds(ref, creatorOf) : [])).filter((s): s is string => s !== undefined));
  return (problem.refs ?? []).some((r) => steps.has(r));
}
