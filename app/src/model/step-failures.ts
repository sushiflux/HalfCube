// Which steps of the last rebuild failed and why, read from the engine's step states (ModelView.steps), for the browser tree
// and the timeline. A step fails with its own problem (profile_not_found, reference_lost, reference_ambiguous, face_not_planar,
// join_disjoint, join_adds_nothing, kernel_failed ...) or with upstream_failed, which names the failed step it builds on (refs). Following those
// refs leads to the step whose own problem it is, so a long chain can point at the one step the user has to fix.
//
// The engine never guesses a replacement for a lost sketch region or body face: the step stays in the timeline, fails, and the
// body keeps the state of the last step that succeeded. The same holds for every input: a sketch region that a change of the
// sketch took away, and a body face that a change of an earlier step took away.
import type { Problem, StepStatus } from "../engine/generated/protocol.ts";

export interface StepFailure {
  featureId: string;
  /** The step's own answer from the engine. */
  problem: Problem;
  /**
   * The step whose own problem it is: featureId itself, or for upstream_failed the first step down the chain of refs that failed
   * for a reason of its own (the step to fix).
   */
  cause: string;
  /** The problem of the cause step (the same as problem when the step failed for a reason of its own). */
  causeProblem: Problem;
}

const UPSTREAM = "upstream_failed";

/** The failure of one step, or null when it did not fail (ok, warning, skipped, or not in the answer). */
export function stepFailure(steps: readonly StepStatus[], featureId: string): StepFailure | null {
  const byId = new Map(steps.map((s) => [s.featureId, s] as const));
  return failureOf(byId, featureId);
}

/** Every failed step of the answer, in timeline order (the order of steps). */
export function stepFailures(steps: readonly StepStatus[]): StepFailure[] {
  const byId = new Map(steps.map((s) => [s.featureId, s] as const));
  const out: StepFailure[] = [];
  for (const s of steps) {
    const f = failureOf(byId, s.featureId);
    if (f) out.push(f);
  }
  return out;
}

function failureOf(byId: ReadonlyMap<string, StepStatus>, featureId: string): StepFailure | null {
  const own = byId.get(featureId);
  if (!own || own.state !== "error" || !own.problem) return null;
  let cause = own;
  const seen = new Set<string>([featureId]);
  // An upstream failure names the step it builds on; stop at a step without a failure of its own in this answer or at a loop.
  while (cause.problem?.code === UPSTREAM) {
    const next = cause.problem.refs?.map((id) => byId.get(id)).find((s) => s !== undefined && s.state === "error" && s.problem !== undefined);
    if (!next || seen.has(next.featureId)) break;
    seen.add(next.featureId);
    cause = next;
  }
  return { featureId, problem: own.problem, cause: cause.featureId, causeProblem: cause.problem! };
}
