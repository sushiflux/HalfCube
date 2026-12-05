// The words of what the offset face dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the
// error code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { failureReserveOf } from "../../ui/feature-dialog/failure.ts";
import { quantityReserve } from "../common/message-reserve.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";
import { endedBodyReserve } from "../common/ended-body.ts";

/** The code prefix of the dialog's failures: HC-OFFSET-FACE-OFFSET_FACE_THROUGH, HC-OFFSET-FACE-ENGINE ... */
export const CODE_PREFIX = "HC-OFFSET-FACE";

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
        headline: t(rejected ? "steps.offsetFace.commitFailedTitle" : "steps.offsetFace.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `${CODE_PREFIX}-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.offsetFace.commitFailedLead" : "steps.offsetFace.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.offsetFace.engineTitle"),
        code: `${CODE_PREFIX}-ENGINE`,
        details: [
          { kind: "text", text: t("steps.offsetFace.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.offsetFace.invalidTitle"), code: `${CODE_PREFIX}-INVALID`, details: [{ kind: "code", text: failure.message }] };
  }
}

/** The room under the dialog for its folded failure notice (FeatureDialogPanel `failureReserve`). */
export function failureReserve(t: Translate): { headline: string; code: string }[] {
  return failureReserveOf(CODE_PREFIX, {
    problem: [t("steps.offsetFace.previewFailedTitle"), t("steps.offsetFace.commitFailedTitle")],
    engine: t("steps.offsetFace.engineTitle"),
    invalid: t("steps.offsetFace.invalidTitle"),
  });
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.offsetFace.facesLost"),
    t("steps.offsetFace.facesAmbiguous"),
    t("steps.offsetFace.distanceTip"),
    t("steps.offsetFace.errorZero"),
    t("steps.offsetFace.facesUnsuitable"),
    t("steps.offsetFace.invalidDocument"),
    ...quantityReserve(t, ["length"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the pick field says; it is no warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noFaces":
      return t("steps.offsetFace.invalidNoFaces");
    case "document":
      // The document check refuses only what the dialog cannot make (faces of two bodies, a face twice); its English sentence is in the
      // engine-facing text of the command, the line says what to do.
      return t("steps.offsetFace.invalidDocument");
  }
}
