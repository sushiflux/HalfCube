// The words of what the shell dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { failureReserveOf, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";
import { namedTexts, quantityReserve } from "../common/message-reserve.ts";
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
        headline: t(rejected ? "steps.shell.commitFailedTitle" : "steps.shell.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-SHELL-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.shell.commitFailedLead" : "steps.shell.previewFailedLead") },
          // The engine's sentence names the face and the numbers exactly; it goes with the copied text.
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.shell.engineTitle"),
        code: "HC-SHELL-ENGINE",
        details: [
          { kind: "text", text: t("steps.shell.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.shell.invalidTitle"), code: "HC-SHELL-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** The room under the dialog for the folded notice of a failure (FeatureDialogPanel `failureReserve`). */
export function failureReserve(t: Translate): { headline: string; code: string }[] {
  return failureReserveOf("HC-SHELL", {
    problem: [t("steps.shell.previewFailedTitle"), t("steps.shell.commitFailedTitle")],
    engine: t("steps.shell.engineTitle"),
    invalid: t("steps.shell.invalidTitle"),
  });
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = [t("steps.shell.thickness"), t("steps.shell.thicknessTotal")];
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.shell.facesLost"),
    t("steps.shell.facesAmbiguous"),
    t("steps.shell.facesUnsuitable"),
    t("steps.shell.sideInsideTip"),
    t("steps.shell.sideOutsideTip"),
    t("steps.shell.sideBothTip"),
    t("steps.shell.closedTip"),
    t("steps.shell.invalidNoBody"),
    ...namedTexts(t, "steps.shell.errorPositive", names),
    ...namedTexts(t, "steps.shell.errorTooThin", names, { min: decimalComma ? "0,001 mm" : "0.001 mm" }),
    ...quantityReserve(t, ["length"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. */
export function invalidWords(t: Translate, reason: InvalidReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noBody":
      return t("steps.shell.invalidNoBody");
    case "document":
      return reason.text;
  }
}
