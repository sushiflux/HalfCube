// The words of what a wall dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error code,
// the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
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
        headline: t(rejected ? "steps.wall.commitFailedTitle" : "steps.wall.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-WALL-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.wall.commitFailedLead" : "steps.wall.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.wall.engineTitle"),
        code: "HC-WALL-ENGINE",
        details: [
          { kind: "text", text: t("steps.wall.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.wall.invalidTitle"), code: "HC-WALL-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show for this kind of wall, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, type: "rib" | "web", decimalComma: boolean): string[] {
  const names = [t("steps.wall.thickness"), t("steps.wall.depth")];
  const curves = t(`steps.${type}.curvesHint`);
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    t("steps.wall.curvesLost"),
    ...endedBodyReserve(t),
    `${curves} ${t("steps.wall.hintInPlane")}`,
    `${curves} ${t("steps.wall.hintNormal")}`,
    t("steps.wall.sideSymmetricTip"),
    t("steps.wall.sideOneTipInPlane"),
    t("steps.wall.sideOtherTipInPlane"),
    t("steps.wall.sideOneTipNormal"),
    t("steps.wall.sideOtherTipNormal"),
    ...namedTexts(t, "steps.wall.errorZero", names),
    ...namedTexts(t, "steps.wall.errorPositive", names),
    ...quantityReserve(t, ["length"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the pick fields say; it is not a warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noCurves":
      return t("steps.wall.invalidNoCurves");
    case "noBody":
      return t("steps.wall.invalidNoBody");
    case "document":
      return reason.text;
  }
}
