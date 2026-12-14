// The words of the 3D curve dialog besides its field names: the message under the fields, what a failed step says about a source, the notice of a
// failure, the status line, and the room they keep. Pure: text in, text out.
import { isPlaneSurface } from "../../document/kinds/curve3d.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { failureReserveOf, type DialogMessage, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { endedBodyReserve, endedBodyWords } from "../common/ended-body.ts";
import { stepNameOf } from "../common/geom-words.ts";
import { namesReferenceSteps } from "../common/reference-problem.ts";
import type { Curve3dState } from "./command.ts";
import { definitionOf, refsOf, type Curve3dKind, type RefField } from "./draft.ts";

const CODE = "HC-CURVE3D";

/** The message of each kind : what the kind does and what to click. */
export const KIND_MESSAGE = { intersection: "msgIntersection", projection: "msgProjection", edges: "msgEdges", points: "msgPoints" } as const satisfies Readonly<Record<Curve3dKind, string>>;

/** What the engine holds against the current values, or against the ones OK was pressed with; null: nothing. */
export function problemOfState(state: Curve3dState): Problem | null {
  if (state.failure?.kind === "rejected") return state.failure.problem;
  return state.view.step?.state === "error" ? (state.view.step.problem ?? null) : null;
}

/** Both sides of an intersection are planes: they meet in a straight line, which is no 3D curve (the document check refuses it too). */
export const twoPlanes = (state: Curve3dState): boolean => state.draft.kind === "intersection" && state.draft.first !== undefined && state.draft.second !== undefined && isPlaneSurface(state.draft.first) && isPlaneSurface(state.draft.second);

export function dialogMessage(t: Translate, state: Curve3dState): DialogMessage {
  if (twoPlanes(state)) return { text: t("steps.curve3d.twoPlanes"), problem: true };
  if (state.view.invalid !== null) return { text: t("steps.curve3d.notBefore"), problem: true };
  if (definitionOf(state.draft) !== null && state.view.pending) return { text: t("steps.curve3d.pending"), problem: false };
  return { text: t(`steps.curve3d.${KIND_MESSAGE[state.draft.kind]}`), problem: false };
}

/** Every message the line under the fields can show, so the longest one never moves a row. */
export function messageReserve(t: Translate): string[] {
  return [
    ...Object.values(KIND_MESSAGE).map((key) => t(`steps.curve3d.${key}`)),
    ...(["twoPlanes", "notBefore", "pending", "referenceLost", "referenceAmbiguous"] as const).map((key) => t(`steps.curve3d.${key}`)),
    ...endedBodyReserve(t),
  ];
}

/** OK works: every source is chosen and can stand here, and the engine did not refuse these values. */
export function canConfirm(state: Curve3dState): boolean {
  return definitionOf(state.draft) !== null && !twoPlanes(state) && state.view.invalid === null && state.view.step?.state !== "error" && !state.confirming;
}

/** The field a problem's reference names ("definition.first.face" is the first surface, "definition.edges[2]" the edges). */
function fieldOfProblem(problem: Problem): RefField | null {
  const field = problem.reference?.field;
  const m = field === undefined ? null : /^definition\.(first|second|curves|faces|edges|points)\b/.exec(field);
  return m ? (m[1] as RefField) : null;
}

/** What a field says when its source is gone, cannot be told from its pieces, or stands on a step that failed; null: nothing is wrong with it. */
export function lostReference(t: Translate, state: Curve3dState, field: RefField, doc: Pick<HalfCubeDocument, "timeline" | "components">): { text: string; kind: "lost" | "ambiguous" } | null {
  const problem = problemOfState(state);
  const refs = refsOf(state.draft, field);
  if (!problem || refs.length === 0) return null;
  const lost = { text: t("steps.curve3d.referenceLost"), kind: "lost" as const };
  // The engine names the field a source sits in; an earlier step that failed or ended a body is named itself.
  const named = fieldOfProblem(problem) === field;
  if (problem.code === "reference_lost") return named ? lost : null;
  if (problem.code === "reference_ambiguous") return named ? { text: t("steps.curve3d.referenceAmbiguous"), kind: "ambiguous" } : null;
  const geoms = refs.filter((r) => r.kind !== "body") as Parameters<typeof namesReferenceSteps>[1];
  return namesReferenceSteps(problem, geoms, doc) ? { ...lost, text: endedBodyWords(t, doc, problem) ?? lost.text } : null;
}

/** The notice under the dialog: the engine refused the values, or it did not answer. Null while all is well. */
export function failureNotice(t: Translate, state: Curve3dState, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure | null {
  if (state.phase === "idle") return null;
  const headline = t(state.mode === "edit" ? "steps.curve3d.failedEditTitle" : "steps.curve3d.failedTitle");
  const { failure, view } = state;
  const error = failure?.kind === "engine" ? failure.error : failure ? null : view.error;
  if (error) return { headline, code: `${CODE}-ENGINE`, details: [{ kind: "text", text: t("steps.curve3d.engineText") }, { kind: "code", text: error.message, copyOnly: true }] };
  if (failure?.kind === "invalid") return { headline, code: `${CODE}-INVALID`, details: [{ kind: "code", text: failure.message }] };
  const problem = problemOfState(state);
  if (!problem) return null;
  // curve3d_empty and reference_unsuitable name their cause in problem.reason: the texts of the problem itself.
  const reason = problemText(t, problem, (id) => stepNameOf(t, doc, id), { settings: doc.settings, decimalComma });
  return { headline, reason, code: `${CODE}-${problem.code.toUpperCase()}`, details: [{ kind: "code", text: problem.message, copyOnly: true }] };
}

/** The room under the dialog for the folded notice. */
export const failureReserve = (t: Translate): { headline: string; code: string }[] =>
  failureReserveOf(CODE, { problem: [t("steps.curve3d.failedTitle"), t("steps.curve3d.failedEditTitle")] });

/** The status line while the dialog is open: what to do while nothing is chosen, the preview and the keys once the curve is there. */
export function statusText(t: Translate, state: Curve3dState): string | null {
  if (state.phase === "idle") return null;
  const ready = definitionOf(state.draft) !== null && (state.view.step?.state === "ok" || state.view.step?.state === "warning");
  return ready ? t("steps.curve3d.statusPreview", { name: state.name ?? "" }) : t("steps.curve3d.status");
}
