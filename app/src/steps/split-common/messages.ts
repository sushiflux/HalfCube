// The words of what a split dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error code,
// the technical lines for the copy button), why OK is off, and which field a lost reference belongs to. The three split kinds say it the same way,
// each in its own words (steps.<kind>.*). Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { failureReserveOf, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { bodyNameOf, stepNameOf } from "../common/geom-words.ts";
import { inUseText } from "../common/message-reserve.ts";
import { referenceProblemOf, type ReferenceProblem } from "../common/reference-problem.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason, SplitType } from "./editor.ts";

/** The error code prefix of a kind (HC-SPLITBODY-SPLIT_MISSES). */
const CODE: Readonly<Record<SplitType, string>> = { splitBody: "HC-SPLITBODY", splitFace: "HC-SPLITFACE", splitSilhouette: "HC-SPLITSILHOUETTE" };

function headline(t: Translate, problem: Problem, doc: HalfCubeDocument, decimalComma: boolean): string {
  try {
    return problemText(t, problem, (id) => describeDocumentId(t, doc, id, decimalComma), { settings: doc.settings, decimalComma });
  } catch {
    // A code this version does not know: the engine's own text is better than nothing.
    return problem.message;
  }
}

export function failureText(t: Translate, kind: SplitType, failure: CommandFailure, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure {
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      return {
        headline: t(rejected ? `steps.${kind}.commitFailedTitle` : `steps.${kind}.previewFailedTitle`),
        reason: headline(t, problem, doc, decimalComma),
        code: `${CODE[kind]}-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? `steps.${kind}.commitFailedLead` : `steps.${kind}.previewFailedLead`) },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t(`steps.${kind}.engineTitle`),
        code: `${CODE[kind]}-ENGINE`,
        details: [
          { kind: "text", text: t(`steps.${kind}.engineText`) },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t(`steps.${kind}.invalidTitle`), code: `${CODE[kind]}-INVALID`, details: [{ kind: "code", text: failure.message }] };
  }
}

/** The room under a dialog for the folded notice of a failure, in the active language (FeatureDialogPanel `failureReserve`). */
export function failureReserve(t: Translate, kind: SplitType): { headline: string; code: string }[] {
  return failureReserveOf(CODE[kind], {
    problem: [t(`steps.${kind}.previewFailedTitle`), t(`steps.${kind}.commitFailedTitle`)],
    engine: t(`steps.${kind}.engineTitle`),
    invalid: t(`steps.${kind}.invalidTitle`),
  });
}

/** Why OK is off, as the dialog says it; null when nothing is wrong or only something is not chosen yet (that is what the pick fields say). */
export function invalidWords(t: Translate, kind: SplitType, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null || reason.kind === "incomplete") return null;
  if (reason.kind === "bodyInUse") return t("steps.splitBody.invalidInUse", { body: bodyNameOf(t, doc, reason.body), steps: reason.steps.map((id) => stepNameOf(t, doc, id)).join(", ") });
  return t(`steps.${kind}.invalidDocument`);
}

/** The texts every split dialog can show in its message line besides its own (FeatureDialog `messageReserve`). */
export function commonReserve(t: Translate, kind: SplitType): string[] {
  return [t(`steps.${kind}.invalidDocument`), ...(kind === "splitBody" ? [inUseText(t, "steps.splitBody.invalidInUse")] : [])];
}

/**
 * Which field a problem of the engine is about and how: a stored reference names its path in the step ("faces[0]", "tools[1].face", "tool.curves[0]",
 * "direction"), so the field whose path starts with one of `fields` is the one; null for a problem that is about no reference of this dialog.
 */
export function lostField<K extends string>(problem: Problem | null, fields: readonly K[]): { field: K; kind: ReferenceProblem } | null {
  const kind = referenceProblemOf(problem);
  const path = problem?.reference?.field;
  if (kind === null || path === undefined) return null;
  const field = fields.find((f) => path === f || path.startsWith(`${f}[`) || path.startsWith(`${f}.`));
  return field === undefined ? null : { field, kind };
}
