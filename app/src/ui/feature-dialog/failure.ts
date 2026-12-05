// How a function dialog hands a failure to its panel: a structured FeatureFailure (what failed, why, the code, the technical lines) instead of one
// string that the frame had to take apart again. Pure, so the kinds, the panel and the tests build and read it the same way.
import { STEP_PROBLEM_CODES } from "../../engine/generated/protocol.ts";
import type { ErrorBlock } from "../errorText.ts";

/**
 * A failure of the preview or of OK in a function dialog (ui-regeln, "how an error is shown"): the headline says what failed and stays visible
 * with the code; the reason is the first block behind the arrow, the details follow it. The copy button copies all of it, also while folded.
 */
export interface FeatureFailure {
  /** What failed, short ("Vorschau nicht möglich", "Spirale nicht übernommen"). Never contains the reason. */
  headline: string;
  /** Why, in plain words ("Die Skizze ist nicht geschlossen"): the first block behind the arrow. Absent when the headline says it all (an engine failure). */
  reason?: string;
  /** The error code, shown with the headline and never folded away. */
  code: string;
  /** The rest behind the arrow, after the reason: the lead sentence, the engine's own line (`copyOnly` for the copy button). */
  details: readonly ErrorBlock[];
}

/** The blocks behind the arrow and in the copied text: the reason first, then the details. */
export function failureBlocks(failure: FeatureFailure): ErrorBlock[] {
  return failure.reason !== undefined && failure.reason !== "" ? [{ kind: "text", text: failure.reason }, ...failure.details] : [...failure.details];
}

/** The longest error code a kind can make with a problem of the engine, as the notice would show it: HC-<KIND>-PATTERN_DIRECTIONS_PARALLEL and the like. */
const LONGEST_PROBLEM_CODE = STEP_PROBLEM_CODES.reduce((longest, code) => (code.length > longest.length ? code : longest), "").toUpperCase();

/**
 * The texts the room of a folded failure notice is reserved for (ErrorNoticeReserve): every headline a kind can show, each with the code that
 * goes with it. A refused preview or OK (`problem`) carries the code of the engine's problem (the longest one is counted), an engine that did
 * not answer and an input the command refused have their own short codes. `prefix` is the kind's code prefix ("HC-HOLE"). The kinds call this
 * with the headlines of the active language, so the room is right in German and English alike.
 */
export function failureReserveOf(prefix: string, headlines: { problem: readonly string[]; engine?: string; invalid?: string }): { headline: string; code: string }[] {
  return [
    ...headlines.problem.map((headline) => ({ headline, code: `${prefix}-${LONGEST_PROBLEM_CODE}` })),
    ...(headlines.engine !== undefined ? [{ headline: headlines.engine, code: `${prefix}-ENGINE` }] : []),
    ...(headlines.invalid !== undefined ? [{ headline: headlines.invalid, code: `${prefix}-INVALID` }] : []),
  ];
}
