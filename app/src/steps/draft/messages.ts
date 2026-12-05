// The words of what the draft dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { failureReserveOf, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { namedTexts, quantityReserve } from "../common/message-reserve.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";
import { endedBodyReserve } from "../common/ended-body.ts";

function headline(t: Translate, problem: Parameters<typeof problemText>[1], doc: HalfCubeDocument, decimalComma: boolean): string {
  try {
    return problemText(t, problem, (id) => describeDocumentId(t, doc, id, decimalComma), { settings: doc.settings, decimalComma });
  } catch {
    // A code this version does not know: the engine's own text is better than nothing.
    return problem.message;
  }
}

export function failureText(t: Translate, failure: CommandFailure, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure {
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      return {
        headline: t(rejected ? "steps.draft.commitFailedTitle" : "steps.draft.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-DRAFT-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.draft.commitFailedLead" : "steps.draft.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.draft.engineTitle"),
        code: "HC-DRAFT-ENGINE",
        details: [
          { kind: "text", text: t("steps.draft.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.draft.invalidTitle"), code: "HC-DRAFT-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** The room under a dialog for the folded notice of a failure, in the active language (FeatureDialogPanel `failureReserve`). */
export function failureReserve(t: Translate): { headline: string; code: string }[] {
  return failureReserveOf("HC-DRAFT", {
    problem: [t("steps.draft.previewFailedTitle"), t("steps.draft.commitFailedTitle")],
    engine: t("steps.draft.engineTitle"),
    invalid: t("steps.draft.invalidTitle"),
  });
}

/** The names of the angle fields in the dialog, in the order of the rows: the angle and the angle of the other side. */
export function fieldNames(t: Translate): string[] {
  return [t("steps.draft.angle"), t("steps.draft.angle2")];
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = fieldNames(t);
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.draft.facesLost"),
    t("steps.draft.facesAmbiguous"),
    t("steps.draft.facesUnsuitable"),
    t("steps.draft.neutralLost"),
    t("steps.draft.neutralAmbiguous"),
    t("steps.draft.neutralUnsuitable"),
    t("steps.draft.pullLost"),
    t("steps.draft.pullAmbiguous"),
    t("steps.draft.pullUnsuitable"),
    t("steps.draft.hint"),
    t("steps.draft.hintTwoSided"),
    ...namedTexts(t, "steps.draft.errorZero", names),
    ...namedTexts(t, "steps.draft.errorRange", names),
    ...quantityReserve(t, ["angle"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the pick fields say; it is no warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noFaces":
      return t("steps.draft.invalidNoFaces");
    case "noNeutral":
      return t("steps.draft.invalidNoNeutral");
    case "document":
      return reason.text;
  }
}
