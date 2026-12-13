// The words of what the pattern dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the
// error code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import { PATTERN_MAX_COPIES, PATTERN_MIN_SIZE } from "../../document/kinds/pattern.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { countErrorText, problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { inUseText, namedTexts, quantityReserve } from "../common/message-reserve.ts";
import type { CommandFailure } from "./pattern-command.ts";
import type { InvalidReason } from "./pattern-editor.ts";
import { PATTERN_COUNT_RULE } from "./pattern-form.ts";
import { endedBodyReserve } from "../common/ended-body.ts";
import { unsuitableReserve } from "../common/reference-problem.ts";

/** The problems whose references are the indices of places ("2", "1"), not ids of the document: they are shown as they are. */
const PLACE_REFS = new Set(["pattern_overlap_none"]);

function headline(t: Translate, problem: Parameters<typeof problemText>[1], doc: HalfCubeDocument, decimalComma: boolean): string {
  const describe = (id: string) => (PLACE_REFS.has(problem.code) && /^\d+$/.test(id) ? id : describeDocumentId(t, doc, id, decimalComma));
  try {
    return problemText(t, problem, describe, { settings: doc.settings, decimalComma });
  } catch {
    // A code this version does not know: the engine's own text is better than nothing.
    return problem.message;
  }
}

/** A failure of the preview or of OK as the panel shows it: what failed in the headline, the cause as the reason, the technical lines behind them. */
export function failureText(t: Translate, failure: CommandFailure, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure {
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      return {
        headline: t(rejected ? "steps.pattern.commitFailedTitle" : "steps.pattern.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-PATTERN-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.pattern.commitFailedLead" : "steps.pattern.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.pattern.engineTitle"),
        code: "HC-PATTERN-ENGINE",
        details: [
          { kind: "text", text: t("steps.pattern.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.pattern.invalidTitle"), code: "HC-PATTERN-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/**
 * The notice while OK is off because the document check refuses the values for a reason the dialog has no own words for (InvalidReason
 * "document"): the message line says it in the dialog's language (invalidWords), and the check's own sentences (English, with paths of the
 * document) go only into the copied text, never into the line. Null for every other reason.
 */
export function invalidFailure(t: Translate, reason: InvalidReason | null): FeatureFailure | null {
  if (reason?.kind !== "document") return null;
  return { headline: t("steps.pattern.invalidTitle"), code: "HC-PATTERN-INVALID", details: [{ kind: "code", text: reason.text, copyOnly: true }] };
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. */
export function invalidWords(t: Translate, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noObject":
      return t("steps.pattern.invalidNoObject");
    case "noDirection":
      return t("steps.pattern.invalidNoDirection");
    case "noAxis":
      return t("steps.pattern.invalidNoAxis");
    case "noPath":
      return t("steps.pattern.invalidNoPath");
    case "noTarget":
      return t("steps.pattern.invalidNoTarget");
    case "tooMany":
      return t("steps.pattern.invalidTooMany", { copies: reason.copies, allowed: reason.allowed });
    case "bodyInUse": {
      const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === reason.body)?.name ?? reason.body;
      const steps = reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ");
      return t("steps.pattern.invalidInUse", { body, steps });
    }
    case "noCopyLeft":
      return t("steps.pattern.invalidNoCopyLeft");
    // The document check's own sentences are English and name paths of the document: they stay in the command's answer, never in this line.
    case "document":
      return t("steps.pattern.invalidDocument");
  }
}

/** The not-chosen-yet states: the pick fields say them, they are no problem to scold about. */
export const isNotChosenYet = (reason: InvalidReason | null): boolean =>
  reason !== null && (reason.kind === "noObject" || reason.kind === "noDirection" || reason.kind === "noAxis" || reason.kind === "noPath");

/** The labels a field of the dialog can have, in every layout and kind of distance (PatternPanel nameOf). */
const FIELD_LABELS = [
  "count1",
  "count2",
  "spacing1",
  "spacing1Start",
  "spacing1Total",
  "spacing2",
  "spacing2Total",
  "angle",
  "angleTotal",
  "spacingEnd",
  "sizeStart",
  "sizeEnd",
  "radiusStart",
  "radiusEnd",
] as const;

/**
 * Every message the pattern dialog's line can show, for the room the frame keeps under the fields (FeatureDialog messageReserve): the line is as
 * tall as the longest of them, so no message of any layout moves a row below it. The hints of all three layouts with the largest copy count,
 * the lost references and objects, why OK is off, the problems of the fields with every label a field can have, what a count field says about
 * a count it cannot take, and what a number or formula field says about a text it cannot read (quantityReserve, the formula errors included).
 */
export function patternMessageReserve(t: Translate, decimalComma: boolean): string[] {
  const most = t("steps.pattern.copiesCount", { n: PATTERN_MAX_COPIES });
  const names = FIELD_LABELS.map((key) => t(`steps.pattern.${key}`));
  const tooMany = { copies: PATTERN_MAX_COPIES * 100, allowed: PATTERN_MAX_COPIES };
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.pattern.objectsLost"),
    t("steps.pattern.directionLost"),
    t("steps.pattern.referenceAmbiguous"),
    t("steps.pattern.axisLost"),
    t("steps.pattern.pathLost"),
    ...(["hintRectangular", "hintCircular", "hintPath"] as const).map((key) => `${t(`steps.pattern.${key}`)} ${most}`),
    t("steps.pattern.invalidNoTarget"),
    t("steps.pattern.objectsUnsuitable"),
    t("steps.pattern.directionUnsuitable"),
    t("steps.pattern.axisUnsuitable"),
    t("steps.pattern.pathUnsuitable"),
    ...unsuitableReserve(t, ["chain_empty", "chain_gap", "chain_branch", "chain_curve_twice", "chain_closed_with_others", "chain_join_failed", "curve_no_length"]),
    t("steps.pattern.invalidTooMany", tooMany),
    inUseText(t, "steps.pattern.invalidInUse"),
    t("steps.pattern.invalidNoCopyLeft"),
    t("steps.pattern.invalidDocument"),
    t("steps.pattern.errorTurn"),
    t("steps.pattern.errorEndAgainst"),
    t("steps.pattern.errorTooMany", tooMany),
    ...namedTexts(t, "steps.pattern.errorCount", names),
    ...namedTexts(t, "steps.pattern.errorZero", names),
    ...namedTexts(t, "steps.pattern.errorSizeSmall", names, { min: PATTERN_MIN_SIZE }),
    ...namedTexts(t, "steps.pattern.errorRadiusNegative", names),
    ...(["notWhole", "tooFew", "tooMany"] as const).map((error) =>
      countErrorText(t, { ok: false, error, text: "12,5 xy", rule: PATTERN_COUNT_RULE, ...(error === "notWhole" ? {} : { value: error === "tooFew" ? 1 : PATTERN_MAX_COPIES * 100 }) }),
    ),
    ...quantityReserve(t, ["length", "angle"], decimalComma),
  ];
}
