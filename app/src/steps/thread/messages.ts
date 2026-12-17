// The words of what the thread dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), and why OK is off. Pure: text in, text out.
//
// The words of the problems of the thread step are the shared ones (model.problem.thread_*): one code, several causes told apart by the problem's
// values (model/problem-variants.ts), the lengths and diameters written in the unit of the document (model/texts.ts). This file only decides which
// problems the dialog shows in its own message line, and builds the notice of a failure.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";
import { namedTexts, quantityReserve } from "../common/message-reserve.ts";
import { endedBodyReserve } from "../common/ended-body.ts";

/** The codes of the thread step that the dialog says in its message line (and not only in the notice under it). */
const OWN_CODES: ReadonlySet<string> = new Set(["thread_not_cylinder", "thread_size_mismatch", "thread_too_long"]);

/** The words of a problem of the thread step (thread_not_cylinder, thread_size_mismatch, thread_too_long), or null for every other one. */
export function ownProblemWords(t: Translate, problem: Problem, doc: HalfCubeDocument, decimalComma: boolean): string | null {
  if (!OWN_CODES.has(problem.code)) return null;
  return problemText(t, problem, (id) => describeDocumentId(t, doc, id, decimalComma), { settings: doc.settings, decimalComma });
}

function headline(t: Translate, problem: Problem, doc: HalfCubeDocument, decimalComma: boolean): string {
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
        headline: t(rejected ? "steps.thread.commitFailedTitle" : "steps.thread.previewFailedTitle"),
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-THREAD-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.thread.commitFailedLead" : "steps.thread.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.thread.engineTitle"),
        code: "HC-THREAD-ENGINE",
        details: [
          { kind: "text", text: t("steps.thread.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.thread.invalidTitle"), code: "HC-THREAD-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = [t("steps.thread.length"), t("steps.thread.offset"), t("steps.thread.pitchOwn")];
  const length = decimalComma ? "10,25 mm" : "10.25 mm";
  const hints = ["hintOuter", "hintInner"] as const;
  const kinds = ["hintCosmetic", "hintModelled"] as const;
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.thread.faceLost"),
    t("steps.thread.faceAmbiguous"),
    // The hint is the kind of thread (outer or inner) and what the thread is (cosmetic or modelled) in one line.
    ...hints.flatMap((h) => kinds.map((k) => `${t(`steps.thread.${h}`)} ${t(`steps.thread.${k}`)}`)),
    ...hints.map((h) => `${t(`steps.thread.${h}`)} ${t("steps.thread.hintSlow", { turns: "96" })}`),
    t("steps.thread.sizeMismatch", { size: "M2,5 × 0,3125", diameter: length }),
    t("steps.thread.clipped", { length }),
    t("steps.thread.errorSizeEmpty"),
    t("steps.thread.errorSizeUnknown", { text: "M10x1,25" }),
    t("steps.thread.errorOffsetNegative"),
    t("steps.thread.errorPitchTooLarge", { max: length, size: "M2,5" }),
    ...namedTexts(t, "steps.thread.errorZero", names),
    ...namedTexts(t, "steps.thread.errorPositive", names),
    // The problems of the thread step the dialog says in its own line (the same words the notice's reason has).
    t("model.problem.thread_not_cylinder"),
    t("model.problem.thread_not_cylinder_inner"),
    t("model.problem.thread_not_cylinder_outer"),
    t("model.problem.thread_not_cylinder_offset", { offset: length, faceLength: length }),
    t("model.problem.thread_size_mismatch", { faceDiameter: length, minorDiameter: length, majorDiameter: length }),
    t("model.problem.thread_size_mismatch_pitch", { pitch: length, majorDiameter: length, allowed: length }),
    t("model.problem.thread_too_long", { turns: "120" }),
    ...quantityReserve(t, ["length"], decimalComma),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the pick field says; it is not a warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noFace":
      return t("steps.thread.invalidNoFace");
    case "document":
      return reason.text;
  }
}
