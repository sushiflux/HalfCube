// The words of what the thicken dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";
import { inUseText, namedTexts, quantityReserve } from "../common/message-reserve.ts";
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
        headline: t(rejected ? "steps.thicken.commitFailedTitle" : "steps.thicken.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-THICKEN-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.thicken.commitFailedLead" : "steps.thicken.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.thicken.engineTitle"),
        code: "HC-THICKEN-ENGINE",
        details: [
          { kind: "text", text: t("steps.thicken.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.thicken.invalidTitle"), code: "HC-THICKEN-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = [t("steps.thicken.thickness"), t("steps.thicken.thicknessTotal")];
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.thicken.facesLost"),
    t("steps.thicken.facesAmbiguous"),
    t("steps.thicken.sideOutsideTip"),
    t("steps.thicken.sideInsideTip"),
    t("steps.thicken.sideBothTip"),
    t("steps.thicken.facesUnsuitable"),
    ...namedTexts(t, "steps.thicken.errorPositive", names),
    ...namedTexts(t, "steps.thicken.errorTooThin", names, { min: decimalComma ? "0,001 mm" : "0.001 mm" }),
    t("steps.thicken.invalidNoTarget"),
    inUseText(t, "steps.thicken.invalidInUse"),
    ...quantityReserve(t, ["length"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the pick field says; it is no warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noFaces":
      return t("steps.thicken.invalidNoFaces");
    case "noTarget":
      return t("steps.thicken.invalidNoTarget");
    case "bodyInUse": {
      const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === reason.body)?.name ?? reason.body;
      const steps = reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ");
      return t("steps.thicken.invalidInUse", { body, steps });
    }
    case "document":
      return reason.text;
  }
}
