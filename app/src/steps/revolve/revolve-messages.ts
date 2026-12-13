// The words of what the revolve dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the
// error code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument, ProfileRef } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import type { CommandFailure } from "./revolve-command.ts";
import type { InvalidReason } from "./revolve-editor.ts";
import { inUseText, namedTexts, quantityReserve } from "../common/message-reserve.ts";
import { namesEndedBody, unsuitableReserve } from "../common/reference-problem.ts";
import { referenceReasonOf } from "../../model/problem-variants.ts";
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
        headline: t(rejected ? "steps.revolve.commitFailedTitle" : "steps.revolve.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-REVOLVE-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.revolve.commitFailedLead" : "steps.revolve.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.revolve.engineTitle"),
        code: "HC-REVOLVE-ENGINE",
        details: [
          { kind: "text", text: t("steps.revolve.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.revolve.invalidTitle"), code: "HC-REVOLVE-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/**
 * What a failed preview says about the axis, so each case gets its own words:
 *   - lost / ambiguous: the reference itself is gone or cannot be told apart (reference_lost, reference_ambiguous); its field says so;
 *   - notInPlane: the axis is there but is turned out of the plane of the areas. The engine (features/revolve_ops.cpp, revolveProfiles)
 *     refuses such an axis with reference_unsuitable, the reason revolve_axis_tilted and the areas' regions as refs (an axis beside the plane and
 *     parallel to it is fine); a refusal without the reason but with the regions as refs is told apart the same way;
 *   - unsuitable: any other reference_unsuitable (an edge that is not straight, a face without an axis).
 * Null when the failure is not about the axis.
 */
export type AxisProblem = "lost" | "ambiguous" | "notInPlane" | "unsuitable";

/**
 * What a failed preview or OK says about the axis. `axisBodies` are the bodies the chosen axis stands on: when an earlier step ended one of them
 * (body_ended) the axis is lost.
 */
export function axisProblemOf(failure: CommandFailure | null, profiles: readonly ProfileRef[], axisBodies: readonly string[] = []): AxisProblem | null {
  if (failure?.kind !== "preview" && failure?.kind !== "rejected") return null;
  const { code, refs = [] } = failure.problem;
  if (namesEndedBody(failure.problem, axisBodies)) return "lost";
  if (code === "reference_lost") return "lost";
  if (code === "reference_ambiguous") return "ambiguous";
  if (code !== "reference_unsuitable") return null;
  if (referenceReasonOf(failure.problem) === "revolve_axis_tilted") return "notInPlane";
  const regions = new Set(profiles.map((p) => p.region));
  return refs.length > 0 && refs.every((r) => regions.has(r)) ? "notInPlane" : "unsuitable";
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = [t("steps.revolve.angle"), t("steps.revolve.angle2"), t("steps.revolve.angleTotal")];
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.revolve.profileLost"),
    t("steps.revolve.axisLost"),
    t("steps.revolve.axisAmbiguous"),
    t("steps.revolve.hint"),
    t("steps.revolve.hintFull"),
    t("steps.revolve.hintSymmetric"),
    t("steps.revolve.hintTwoSides"),
    t("steps.revolve.axisNotInPlane"),
    ...unsuitableReserve(t, ["revolve_axis_tilted"]),
    t("steps.revolve.axisUnsuitable"),
    t("steps.revolve.errorSum"),
    ...namedTexts(t, "steps.revolve.errorZero", names),
    ...namedTexts(t, "steps.revolve.errorPositive", names),
    t("steps.revolve.invalidNoTarget"),
    inUseText(t, "steps.revolve.invalidInUse"),
    ...quantityReserve(t, ["angle"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. The not-chosen-yet states are the pick fields' business, not a warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noProfile":
      return t("steps.revolve.invalidNoProfile");
    case "noAxis":
      return t("steps.revolve.invalidNoAxis");
    case "noTarget":
      return t("steps.revolve.invalidNoTarget");
    case "bodyInUse": {
      const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === reason.body)?.name ?? reason.body;
      const steps = reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ");
      return t("steps.revolve.invalidInUse", { body, steps });
    }
    case "document":
      return reason.text;
  }
}
