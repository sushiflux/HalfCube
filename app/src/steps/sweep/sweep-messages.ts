// The words of what the sweep dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the
// error code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import type { CommandFailure } from "./sweep-command.ts";
import type { InvalidReason } from "./sweep-editor.ts";
import { inUseText, namedTexts, quantityReserve } from "../common/message-reserve.ts";
import { endedBodyReserve } from "../common/ended-body.ts";
import { unsuitableReserve } from "../common/reference-problem.ts";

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
        headline: t(rejected ? "steps.sweep.commitFailedTitle" : "steps.sweep.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-SWEEP-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.sweep.commitFailedLead" : "steps.sweep.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.sweep.engineTitle"),
        code: "HC-SWEEP-ENGINE",
        details: [
          { kind: "text", text: t("steps.sweep.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.sweep.invalidTitle"), code: "HC-SWEEP-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = [t("steps.sweep.twist"), t("steps.sweep.scale")];
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.sweep.profileLost"),
    t("steps.sweep.pathLost"),
    t("steps.sweep.pathAmbiguous"),
    t("steps.sweep.hint"),
    t("steps.sweep.hintFixed"),
    t("steps.sweep.pathUnsuitable"),
    ...unsuitableReserve(t, ["chain_empty", "chain_gap", "chain_branch", "chain_curve_twice", "chain_closed_with_others", "chain_join_failed", "curve_no_length"]),
    ...namedTexts(t, "steps.sweep.errorZero", names),
    ...namedTexts(t, "steps.sweep.errorPositive", names),
    t("steps.sweep.invalidNoTarget"),
    inUseText(t, "steps.sweep.invalidInUse"),
    t("model.quantity.notAFactor", { text: "12,5 xy" }),
    ...quantityReserve(t, ["angle"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. The not-chosen-yet states are the pick fields' business, not a warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noProfile":
      return t("steps.sweep.invalidNoProfile");
    case "noPath":
      return t("steps.sweep.invalidNoPath");
    case "noTarget":
      return t("steps.sweep.invalidNoTarget");
    case "bodyInUse": {
      const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === reason.body)?.name ?? reason.body;
      const steps = reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ");
      return t("steps.sweep.invalidInUse", { body, steps });
    }
    case "document":
      return reason.text;
  }
}
