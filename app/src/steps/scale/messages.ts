// The words of what the scale dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { failureReserveOf, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { expressionReserve, namedTexts } from "../common/message-reserve.ts";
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
        headline: t(rejected ? "steps.scale.commitFailedTitle" : "steps.scale.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-SCALE-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.scale.commitFailedLead" : "steps.scale.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.scale.engineTitle"),
        code: "HC-SCALE-ENGINE",
        details: [
          { kind: "text", text: t("steps.scale.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.scale.invalidTitle"), code: "HC-SCALE-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** The room under a dialog for the folded notice of a failure, in the active language (FeatureDialogPanel `failureReserve`). */
export function failureReserve(t: Translate): { headline: string; code: string }[] {
  return failureReserveOf("HC-SCALE", {
    problem: [t("steps.scale.previewFailedTitle"), t("steps.scale.commitFailedTitle")],
    engine: t("steps.scale.engineTitle"),
    invalid: t("steps.scale.invalidTitle"),
  });
}

/** The smallest factor as the dialog says it: 0.000001 / 0,000001 (never an exponent). */
export const minFactorText = (decimalComma: boolean): string => (decimalComma ? "0,000001" : "0.000001");

/** The names of the factor fields in the dialog, in the order of the rows: the uniform factor and one per axis. */
export function fieldNames(t: Translate): string[] {
  return [t("steps.scale.factor"), t("steps.scale.factorX"), t("steps.scale.factorY"), t("steps.scale.factorZ")];
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = fieldNames(t);
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    t("steps.scale.bodiesLost"),
    t("steps.scale.pointLost"),
    t("steps.scale.pointAmbiguous"),
    t("steps.scale.pointUnsuitable"),
    ...endedBodyReserve(t),
    t("steps.scale.hint"),
    t("steps.scale.hintAxes"),
    ...namedTexts(t, "steps.scale.errorPositive", names),
    ...namedTexts(t, "steps.scale.errorTooSmall", names, { min: minFactorText(decimalComma) }),
    // A factor has no unit: a text that is no number says so in the factor's own words, and every formula error can come while the user types.
    t("model.quantity.notAFactor", { text: "12,5 xy" }),
    ...expressionReserve(t),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the pick field says; it is no warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noBody":
      return t("steps.scale.invalidNoBody");
    case "document":
      return reason.text;
  }
}
