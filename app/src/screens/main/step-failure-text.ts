// The words of a failed step for the browser tree, the timeline and the problem list: what is wrong with the step in the engine's own
// terms ("the face is not flat"), and for a step that only failed because an earlier one did, which step to fix ("Ursache: Extrusion1").
// Pure: text in, text out. The failure itself (and the walk along upstream_failed to its cause) is model/step-failures.ts.
import type { Translate } from "../../i18n/core.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import { problemText, type TextFormat } from "../../model/index.ts";
import type { StepFailure } from "../../model/step-failures.ts";

export interface FailureWords {
  /** Why the step failed, as one sentence (for an upstream failure: that it builds on a failed step, with that step's name). */
  reason: string;
  /** "Ursache: Extrusion1" for a step that failed only because of an earlier one; null when the step's own problem is the reason. */
  cause: string | null;
  /** The longer text for the problem list: the cause step and its own problem. Null together with cause. */
  detail: string | null;
}

function sentence(t: Translate, problem: Problem, nameOf: (id: string) => string, format?: TextFormat): string {
  try {
    return problemText(t, problem, nameOf, format);
  } catch {
    // A code this version does not know: the engine's own text is better than nothing.
    return problem.message;
  }
}

/** format: how lengths in the text are written (the document unit); absent: mm. */
export function failureWords(t: Translate, failure: StepFailure, nameOf: (id: string) => string, format?: TextFormat): FailureWords {
  const reason = sentence(t, failure.problem, nameOf, format);
  if (failure.cause === failure.featureId) return { reason, cause: null, detail: null };
  const name = nameOf(failure.cause);
  return {
    reason,
    cause: t("main.stepFailure.cause", { name }),
    detail: t("main.stepFailure.causeDetail", { name, reason: sentence(t, failure.causeProblem, nameOf, format) }),
  };
}

/** What the warning of a step says (sketch_plane_turned, projected_lost ...), in the same words the problem list uses. */
export function warningReason(t: Translate, problem: Problem, nameOf: (id: string) => string, format?: TextFormat): string {
  return sentence(t, problem, nameOf, format);
}

/** The text a marker shows for a failed step: the reason, and the cause step when it is another one. */
export function markerReason(words: FailureWords): string {
  return words.cause ? `${words.reason} ${words.cause}` : words.reason;
}
