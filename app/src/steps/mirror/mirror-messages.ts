// The words of what the mirror dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the
// error code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import type { CommandFailure } from "./mirror-command.ts";
import type { InvalidReason } from "./mirror-editor.ts";
import { inUseText } from "../common/message-reserve.ts";
import { endedBodyReserve } from "../common/ended-body.ts";

function headline(t: Translate, problem: Parameters<typeof problemText>[1], doc: HalfCubeDocument, decimalComma: boolean): string {
  const describe = (id: string) => describeDocumentId(t, doc, id, decimalComma);
  try {
    return problemText(t, problem, describe, { settings: doc.settings, decimalComma });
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
        headline: t(rejected ? "steps.mirror.commitFailedTitle" : "steps.mirror.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-MIRROR-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.mirror.commitFailedLead" : "steps.mirror.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.mirror.engineTitle"),
        code: "HC-MIRROR-ENGINE",
        details: [
          { kind: "text", text: t("steps.mirror.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.mirror.invalidTitle"), code: "HC-MIRROR-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate): string[] {
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.mirror.objectsLost"),
    t("steps.mirror.hint"),
    t("steps.mirror.planeLost"),
    t("steps.mirror.planeAmbiguous"),
    t("steps.mirror.planeNotPlanar"),
    t("steps.mirror.planeUnsuitable"),
    t("steps.mirror.objectsUnsuitable"),
    t("steps.mirror.invalidNoTarget"),
    inUseText(t, "steps.mirror.invalidInUse"),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. */
export function invalidWords(t: Translate, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noObject":
      return t("steps.mirror.invalidNoObject");
    case "noPlane":
      return t("steps.mirror.invalidNoPlane");
    case "noTarget":
      return t("steps.mirror.invalidNoTarget");
    case "bodyInUse": {
      const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === reason.body)?.name ?? reason.body;
      const steps = reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ");
      return t("steps.mirror.invalidInUse", { body, steps });
    }
    case "document":
      return reason.text;
  }
}

/** The not-chosen-yet states: the pick fields say them, they are no problem to scold about. */
export const isNotChosenYet = (reason: InvalidReason | null): boolean => reason !== null && (reason.kind === "noObject" || reason.kind === "noPlane");
