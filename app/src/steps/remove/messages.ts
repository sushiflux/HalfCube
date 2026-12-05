// The words of what the remove dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { inUseText } from "../common/message-reserve.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";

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
        headline: t(rejected ? "steps.remove.commitFailedTitle" : "steps.remove.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-REMOVE-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.remove.commitFailedLead" : "steps.remove.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.remove.engineTitle"),
        code: "HC-REMOVE-ENGINE",
        details: [
          { kind: "text", text: t("steps.remove.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.remove.invalidTitle"), code: "HC-REMOVE-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate): string[] {
  return [t("steps.remove.bodiesTip"), t("steps.remove.invalidNoBodies"), t("steps.remove.invalidNotOffered", { body: "Körper12" }), inUseText(t, "steps.remove.invalidInUse")];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the field says; it is no warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  switch (reason.kind) {
    case "noBodies":
      return t("steps.remove.invalidNoBodies");
    case "notOffered":
      return t("steps.remove.invalidNotOffered", { body: bodyName(reason.body) });
    case "bodyInUse": {
      const steps = reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ");
      return t("steps.remove.invalidInUse", { body: bodyName(reason.body), steps });
    }
    case "document":
      return reason.text;
  }
}
