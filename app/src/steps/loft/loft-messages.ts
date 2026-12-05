// The words of what the loft dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the
// error code, the technical lines for the copy button), why OK is off, and why a click in the view changed nothing. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import type { ChainRefusal } from "../common/chain-pick.ts";
import type { CommandFailure } from "./loft-command.ts";
import type { InvalidReason } from "./loft-editor.ts";
import type { LoftRefusal } from "./loft-pick.ts";
import { inUseText } from "../common/message-reserve.ts";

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
        headline: t(rejected ? "steps.loft.commitFailedTitle" : "steps.loft.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-LOFT-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.loft.commitFailedLead" : "steps.loft.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.loft.engineTitle"),
        code: "HC-LOFT-ENGINE",
        details: [
          { kind: "text", text: t("steps.loft.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.loft.invalidTitle"), code: "HC-LOFT-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate): string[] {
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    t("steps.loft.sectionsLost"),
    t("steps.loft.hint"),
    t("steps.loft.hintRails"),
    t("steps.loft.hintCentreLine"),
    t("steps.loft.invalidNoProfile"),
    t("steps.loft.invalidClosed"),
    t("steps.loft.invalidNoTarget"),
    inUseText(t, "steps.loft.invalidInUse"),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. */
export function invalidWords(t: Translate, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "fewSections":
      return t("steps.loft.invalidFewSections");
    case "noProfile":
      return t("steps.loft.invalidNoProfile");
    case "closedTooFew":
      return t("steps.loft.invalidClosed");
    case "noRail":
      return t("steps.loft.invalidNoRail");
    case "noCentreLine":
      return t("steps.loft.invalidNoCentreLine");
    case "noTarget":
      return t("steps.loft.invalidNoTarget");
    case "bodyInUse": {
      const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === reason.body)?.name ?? reason.body;
      const steps = reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ");
      return t("steps.loft.invalidInUse", { body, steps });
    }
    case "document":
      return reason.text;
  }
}

/** The status line of a click in the view that changed nothing. */
export function refusalWords(t: Translate, why: LoftRefusal | ChainRefusal | "endsTaken"): string {
  switch (why) {
    case "noStartPoint":
      return t("steps.loft.noStartPoint");
    case "noGuide":
      return t("steps.loft.noGuide");
    case "notUsable":
      return t("steps.loft.notUsable");
    case "endsTaken":
      return t("steps.loft.endsTaken");
    case "afterClosed":
      return t("steps.loft.chainAfterClosed");
    case "closedWithOthers":
      return t("steps.loft.chainClosedWithOthers");
  }
}
