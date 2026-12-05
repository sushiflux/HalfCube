// The words of what the primitive dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why,
// the error code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";
import { inUseText, namedTexts, quantityReserve } from "../common/message-reserve.ts";
import { PRIMITIVES, type PrimitiveType } from "./spec.ts";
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
        headline: t(rejected ? "steps.primitive.commitFailedTitle" : "steps.primitive.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-PRIMITIVE-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.primitive.commitFailedLead" : "steps.primitive.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.primitive.engineTitle"),
        code: "HC-PRIMITIVE-ENGINE",
        details: [
          { kind: "text", text: t("steps.primitive.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.primitive.invalidTitle"), code: "HC-PRIMITIVE-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show for this kind of body, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, type: PrimitiveType, decimalComma: boolean): string[] {
  const spec = PRIMITIVES[type];
  const hasHeight = spec.sizes.some((s) => s.field === "height");
  const names = [
    t("steps.primitive.centerX"),
    t("steps.primitive.centerY"),
    ...spec.sizes.flatMap((s) => (s.field === "height" && spec.symmetric ? [t("steps.primitive.height"), t("steps.primitive.thickness")] : [t(`steps.primitive.${s.field}`)])),
  ];
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.primitive.planeLost"),
    t("steps.primitive.planeAmbiguous"),
    ...(spec.symmetric ? [t("steps.primitive.hintSymmetric")] : []),
    t(hasHeight ? "steps.primitive.hintHeight" : "steps.primitive.hint"),
    ...(type === "torus" ? [t("steps.primitive.tubeTooWide")] : []),
    ...namedTexts(t, "steps.primitive.errorZero", names),
    ...namedTexts(t, "steps.primitive.errorPositive", names),
    t("steps.primitive.invalidNoTarget"),
    t("steps.primitive.planeNotPlanar"),
    inUseText(t, "steps.primitive.invalidInUse"),
    ...quantityReserve(t, ["length"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. The step's own plane-not-chosen state is the pick field's business, not a warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noPlane":
      return t("steps.primitive.invalidNoPlane");
    case "noTarget":
      return t("steps.primitive.invalidNoTarget");
    case "bodyInUse": {
      const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === reason.body)?.name ?? reason.body;
      const steps = reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ");
      return t("steps.primitive.invalidInUse", { body, steps });
    }
    case "document":
      return reason.text;
  }
}
