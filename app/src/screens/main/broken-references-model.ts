// The list of broken references (roadmap 3.2, Konzept E150): every step of the document whose own stored reference is lost or ambiguous, from the step states of the last rebuild.
// Pure: answers in, rows out. The words are said by the dialog (BrokenReferencesDialog.tsx) with the engine's own sentence of the problem (step-failure-text.ts); the repair
// itself is the "Neu wählen" of the step (steps/common/reference-problem.ts, the context menu of the step), which this list only starts.
//
// Nothing is guessed: a row names what is gone, never a replacement; there is no preselection, no "most similar face" and no picture of the old place (the program never
// chooses a replacement; a patent of Dassault Systèmes, US20240126938A1 / EP4357958A3, claims automatic replacement).
//
// What counts: a step that failed for a reason of its own that says its stored input is not there or not unique (hasLostInput: reference_lost, reference_ambiguous,
// face_not_found, profile_not_found, body_ended). The engine reports the first finding of each step. A step that only builds on a failed one (upstream_failed) has nothing to
// choose; it is listed apart as a follower (the list's footnote) when the step it builds on is in the list, so the user sees that it comes back by itself.
import type { Problem, StepStatus } from "../../engine/generated/protocol.ts";
import { stepFailures } from "../../model/step-failures.ts";
import { hasLostInput } from "./timeline-edit-model.ts";

/** What the step refers to, in the words of the list ("Skizzenebene", "Kante"). `reference`: a stored reference the engine did not say more about. */
export type BrokenKind = "plane" | "profile" | "face" | "edge" | "vertex" | "body" | "reference";

/** What is wrong with it: gone (`lost`), cut into several pieces (`ambiguous`), or its body was taken out of the result by an earlier step (`ended`). */
export type BrokenState = "lost" | "ambiguous" | "ended";

export interface BrokenReference {
  /** The step whose reference is broken. */
  featureId: string;
  kind: BrokenKind;
  state: BrokenState;
  /** The engine's own answer for the step; its sentence is the text of the list's fixed field. */
  problem: Problem;
}

/** A step that only builds on a step of the list: nothing to choose, it comes back by itself. */
export interface BrokenFollower {
  featureId: string;
  /** The step of the list it builds on (the first one down the chain that failed for a reason of its own). */
  cause: string;
}

export interface BrokenReferences {
  /** In timeline order. */
  rows: BrokenReference[];
  followers: BrokenFollower[];
}

/** What the problem says the step refers to. The field of the issue tells a sketch's plane ("plane.face") from a reference of the step itself. */
export function kindOfProblem(problem: Pick<Problem, "code" | "reference">): BrokenKind {
  if (problem.code === "profile_not_found") return "profile";
  if (problem.code === "body_ended") return "body";
  if (problem.code === "face_not_found") return "face";
  const issue = problem.reference;
  if (issue === undefined) return "reference";
  if (issue.field === "plane" || issue.field.startsWith("plane.")) return "plane";
  return issue.kind;
}

export function stateOfProblem(problem: Pick<Problem, "code">): BrokenState {
  if (problem.code === "reference_ambiguous") return "ambiguous";
  return problem.code === "body_ended" ? "ended" : "lost";
}

/** The broken references of the answer of the last rebuild, and the steps that only follow from them. */
export function brokenReferences(steps: readonly StepStatus[]): BrokenReferences {
  const rows: BrokenReference[] = [];
  const followers: BrokenFollower[] = [];
  const failures = stepFailures(steps);
  const own = new Set<string>();
  for (const f of failures) {
    if (f.cause !== f.featureId || !hasLostInput({ state: "error", problem: f.problem })) continue;
    own.add(f.featureId);
    rows.push({ featureId: f.featureId, kind: kindOfProblem(f.problem), state: stateOfProblem(f.problem), problem: f.problem });
  }
  for (const f of failures) {
    if (f.cause !== f.featureId && own.has(f.cause)) followers.push({ featureId: f.featureId, cause: f.cause });
  }
  return { rows, followers };
}

/** How many steps have a broken reference (the number of the button in the status bar). */
export const brokenCount = (steps: readonly StepStatus[]): number => brokenReferences(steps).rows.length;

/**
 * The row to choose after the list changed (a repair took one away, the dialog opened again): the wanted step when it is still in the list, else the row that now stands at
 * the place the wanted one had (the next broken reference), else the last one; null for an empty list.
 */
export function rowToChoose(rows: readonly BrokenReference[], wanted: string | null, index = 0): string | null {
  if (rows.length === 0) return null;
  if (wanted !== null && rows.some((r) => r.featureId === wanted)) return wanted;
  return rows[Math.min(Math.max(index, 0), rows.length - 1)]!.featureId;
}

/** The place of a step in the list, for rowToChoose after a repair; 0 when it is not in it. */
export const indexOfRow = (rows: readonly BrokenReference[], featureId: string): number => Math.max(0, rows.findIndex((r) => r.featureId === featureId));
