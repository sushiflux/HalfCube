// The words of what the emboss dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";
import { quantityReserve } from "../common/message-reserve.ts";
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
        headline: t(rejected ? "steps.emboss.commitFailedTitle" : "steps.emboss.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-EMBOSS-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.emboss.commitFailedLead" : "steps.emboss.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.emboss.engineTitle"),
        code: "HC-EMBOSS-ENGINE",
        details: [
          { kind: "text", text: t("steps.emboss.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.emboss.invalidTitle"), code: "HC-EMBOSS-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    t("steps.emboss.profileLost"),
    ...endedBodyReserve(t),
    t("steps.emboss.facesLost"),
    t("steps.emboss.facesAmbiguous"),
    t("steps.emboss.directionLost"),
    t("steps.emboss.directionAmbiguous"),
    t("steps.emboss.hint"),
    t("steps.emboss.hintEngrave"),
    t("steps.emboss.directionInPlane"),
    t("steps.emboss.directionUnsuitable"),
    t("steps.emboss.facesUnsuitable"),
    t("steps.emboss.errorPositive", { name: t("steps.emboss.depth") }),
    ...quantityReserve(t, ["length"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. */
export function invalidWords(t: Translate, reason: InvalidReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noProfile":
      return t("steps.emboss.invalidNoProfile");
    case "noFaces":
      return t("steps.emboss.invalidNoFaces");
    case "document":
      return reason.text;
  }
}
