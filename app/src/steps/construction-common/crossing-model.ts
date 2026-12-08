// The choice of one crossing out of several ("Schnittpunkt k von n") of the point through two curves and of the point at a curve and a plane: which
// state the choice is in, what the browse bar shows and where each of its buttons goes. Pure functions, run in Node; datum-dialog.ts draws the
// field and the message from them.
//
// The count n comes from the engine: a point that was built says how many crossings there are (StepStatus.datum.crossings); a point that was refused
// names the count when the number is too large (the problem's `count`), or has none when the curves cannot meet (the reasons below). Without an
// answer the count is unknown and the bar waits. The number k is the one the command holds (whichText, counted from 1).
import type { Problem, StepStatus } from "../../engine/generated/protocol.ts";
import type { CrossingMarks } from "../../viewport/crossing-marks.ts";
import type { DatumState } from "./datum-command.ts";
import { hasWhich } from "./methods.ts";

/**
 * The five states of the choice:
 *   unknown   the engine has not said how many crossings there are (no references yet, or the answer is on its way the first time)
 *   ok        k is one of n crossings, n is at least two
 *   one       there is exactly one crossing (the bar cannot page)
 *   none      the curves do not meet (the bar cannot page)
 *   tooLarge  k does not exist: it is above n, or the field holds no number
 */
export type CrossingKind = "unknown" | "ok" | "one" | "none" | "tooLarge";

export interface CrossingChoice {
  kind: CrossingKind;
  /** The chosen number counted from 1; null when the field holds no number. */
  k: number | null;
  /** How many crossings there are; null while unknown. */
  n: number | null;
  /** The number the back button chooses, or null when it does nothing (paging runs in a circle: from 1 back to n). */
  prev: number | null;
  /** The number the forward button chooses, or null when it does nothing (from n on to 1). */
  next: number | null;
}

/** The reasons of datum_degenerate that say the two things do not meet at all (the point through two curves, the point at a curve and a plane). */
const NO_CROSSING_REASONS: ReadonlySet<string> = new Set(["curves_parallel", "curves_skew", "curves_miss", "line_parallel_to_plane", "curve_misses_plane", "curve_misses_plane_unmeasured"]);

/** The number of crossings the engine's last answer names, or null when it names none. */
export function crossingCount(step: Pick<StepStatus, "state" | "datum" | "problem"> | null | undefined): number | null {
  if (!step) return null;
  if (step.state === "ok" || step.state === "warning") return step.datum?.crossings ?? null;
  const problem: Problem | undefined = step.state === "error" ? step.problem : undefined;
  if (problem?.code !== "datum_degenerate") return null;
  if (problem.reason === "crossing_number_too_large") return problem.values?.count ?? null;
  return problem.reason !== undefined && NO_CROSSING_REASONS.has(problem.reason) ? 0 : null;
}

/** The state of the choice, from the command's number and the engine's last answer. */
export function crossingChoice(state: Pick<DatumState, "whichText" | "whichOk" | "view">): CrossingChoice {
  // The command reads the text (whichOk: a whole number from 1); a text that does not read is no number.
  const k = state.whichOk ? Number(state.whichText.trim()) : null;
  const n = crossingCount(state.view.step);
  if (n === null) return { kind: "unknown", k, n, prev: null, next: null };
  if (n === 0) return { kind: "none", k, n, prev: null, next: null };
  if (k === null || k > n) return { kind: "tooLarge", k, n, prev: n, next: 1 };
  if (n === 1) return { kind: "one", k, n, prev: null, next: null };
  return { kind: "ok", k, n, prev: k === 1 ? n : k - 1, next: k === n ? 1 : k + 1 };
}

/** The choice is one the engine can build: a crossing that exists, or a count that is not known yet (the engine says then). */
export const crossingBuildable = (choice: CrossingChoice): boolean => choice.kind !== "none" && choice.kind !== "tooLarge";

/**
 * The crossing the view highlights while the dialog is open, or null (nothing is shown). Only a valid, current preview marks: the answer must be a built point
 * with a known count, the choice must be a crossing that exists (not "none", not "too large", not unknown), no new preview may be on its way (it
 * would belong to the old number) and no reference may be missing (the engine's old answer goes with the references, but a stale mark is worse than none).
 * The engine says only how many crossings there are, so no other crossings are named.
 */
export function crossingMarksOf(state: Pick<DatumState, "method" | "whichText" | "whichOk" | "view">): CrossingMarks | null {
  const { view } = state;
  if (state.method === null || !hasWhich(state.method)) return null;
  if (view.pending || view.error !== null || view.invalid !== null) return null;
  const step = view.step;
  if (!step || (step.state !== "ok" && step.state !== "warning")) return null;
  const datum = step.datum;
  if (datum?.kind !== "point" || datum.crossings === undefined) return null;
  const choice = crossingChoice(state);
  if ((choice.kind !== "ok" && choice.kind !== "one") || choice.k === null || choice.n === null) return null;
  return { chosen: { point: [datum.origin.x, datum.origin.y, datum.origin.z], number: choice.k, count: choice.n }, others: [] };
}

/** Hands the marks to the view and returns what takes them away again (an effect's cleanup): a mark never outlives the values it was made for. */
export function applyCrossingMarks(viewport: { setCrossingMarks(marks: CrossingMarks | null): void }, marks: CrossingMarks): () => void {
  viewport.setCrossingMarks(marks);
  return () => viewport.setCrossingMarks(null);
}
