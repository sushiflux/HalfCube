// The words of a failure in the extrude dialog: a headline that says what failed and why, the error code, and the technical lines
// for the copy button. Complete sentences, never cut. Pure: text in, text out.
import { idsInText } from "../../document/id-number.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { elementWord, problemText } from "../../model/index.ts";
import type { ErrorBlock } from "../../ui/errorText.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { CommandFailure } from "./extrude-command.ts";
import { bodyName, faceNameWords } from "./extrude-reference.ts";
import { inUseText, namedTexts, quantityReserve } from "../common/message-reserve.ts";
import { endedBodyReserve } from "../common/ended-body.ts";

/** The document the failure belongs to and the number format: with them the problem names steps and shapes ("Skizze1", "Rechteck 1"). */
export interface FailureContext {
  doc: HalfCubeDocument;
  decimalComma: boolean;
}

/** What an id is called in the texts: the name of the step or shape in the document, or (without a document) its kind. Never the id. */
function namer(t: Translate, context?: FailureContext): (id: string) => string {
  return context ? (id) => describeDocumentId(t, context.doc, id, context.decimalComma) : (id) => elementWord(t, id);
}

/**
 * The engine's own sentence says the same words as the headline: its ids (k3, d16) become names. It is English, and the dialog says it in the
 * words of the interface language already (headline, lead), so it is only in the copied text (copyOnly), like in the sketch dialog.
 */
function engineLine(t: Translate, message: string, context?: FailureContext): ErrorBlock {
  const name = namer(t, context);
  return { kind: "code", text: t("sketch.reject.engineMessage", { message: message.replace(idsInText("plckdfs"), (id) => name(id)) }), copyOnly: true };
}

function problemHeadline(t: Translate, problem: Parameters<typeof problemText>[1], context?: FailureContext): string {
  try {
    return problemText(t, problem, namer(t, context), { settings: context?.doc.settings, decimalComma: context?.decimalComma });
  } catch {
    // A code this version does not know: the engine's own text is better than nothing.
    return problem.message;
  }
}

/**
 * The words for a stored face that is lost or cut into pieces: the headline names the face, the lead says what to do (in this dialog,
 * not "open the step"), and the details hold the stored name and the pieces as the engine named them, for the copy button. Null for
 * any other problem, and for an answer without the reference (then the general words of the problem apply).
 */
function referenceFailureText(t: Translate, failure: Extract<CommandFailure, { kind: "preview" | "rejected" }>, context: FailureContext): FeatureFailure | null {
  const { problem } = failure;
  const issue = problem.reference;
  if (!issue || (problem.code !== "reference_lost" && problem.code !== "reference_ambiguous")) return null;
  const ambiguous = problem.code === "reference_ambiguous";
  const pieces = issue.pieces ?? [];
  const name = faceNameWords(t, context.doc, issue.name);
  const headline = !ambiguous
    ? t("steps.extrude.lostHeadline", { name })
    : pieces.length > 0
      ? t("steps.extrude.ambiguousHeadline", { name, n: pieces.length })
      : t("steps.extrude.ambiguousHeadlineNone", { name });
  const details: ErrorBlock[] = [
    { kind: "text", text: t(ambiguous ? "steps.extrude.ambiguousLead" : "steps.extrude.lostLead") },
    { kind: "text", text: t("steps.extrude.referenceStored", { name: issue.name, body: bodyName(context.doc, issue.body) }) },
  ];
  if (pieces.length > 0) details.push({ kind: "text", text: t("steps.extrude.referencePieces", { pieces: pieces.join(", ") }) });
  details.push(engineLine(t, problem.message, context));
  return {
    headline: t(failure.kind === "rejected" ? "steps.extrude.commitFailedTitle" : "steps.extrude.previewFailedTitle"),
    reason: headline,
    code: `HC-EXTRUDE-${problem.code.toUpperCase()}`,
    details,
  };
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = [t("steps.extrude.taper"), t("steps.extrude.distance2"), t("steps.extrude.taper2"), t("steps.extrude.startOffset")];
  return [
    t("steps.extrude.hintOneSide"),
    t("steps.extrude.hintSymmetric"),
    t("steps.extrude.hintTwoSides"),
    t("steps.extrude.hintToObject"),
    t("steps.extrude.repickHint"),
    t("steps.extrude.profileLostHint"),
    t("steps.extrude.lostHint"),
    t("steps.extrude.ambiguousHint"),
    ...endedBodyReserve(t),
    t("steps.extrude.distanceZero"),
    t("steps.extrude.distanceRule"),
    ...namedTexts(t, "steps.extrude.errorTaper", names),
    ...namedTexts(t, "steps.extrude.errorPositive", names),
    t("steps.extrude.invalidNoTarget"),
    t("steps.extrude.invalidNoToObject"),
    inUseText(t, "steps.extrude.invalidInUse"),
    ...quantityReserve(t, ["length", "angle"], decimalComma),
  ];
}


export function failureText(t: Translate, failure: CommandFailure, context?: FailureContext): FeatureFailure {
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const reference = context ? referenceFailureText(t, failure, context) : null;
      if (reference) return reference;
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      return {
        headline: t(rejected ? "steps.extrude.commitFailedTitle" : "steps.extrude.previewFailedTitle"),
        reason: problemHeadline(t, problem, context),
        code: `HC-EXTRUDE-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.extrude.commitFailedLead" : "steps.extrude.previewFailedLead") },
          engineLine(t, problem.message, context),
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.extrude.engineTitle"),
        code: "HC-EXTRUDE-ENGINE",
        details: [
          { kind: "text", text: t("steps.extrude.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return {
        headline: t("steps.extrude.invalidTitle"),
        code: "HC-EXTRUDE-INVALID",
        details: [{ kind: "code", text: failure.message }],
      };
  }
}
