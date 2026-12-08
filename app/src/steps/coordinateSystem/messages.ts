// The words of the coordinate system dialog besides its field names: the message under the fields, what a failed step says about a reference, the
// notice of a failure, and the room both keep. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { failureReserveOf, type DialogMessage, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { endedBodyReserve, endedBodyWords } from "../common/ended-body.ts";
import { stepNameOf } from "../common/geom-words.ts";
import { namesReferenceSteps } from "../common/reference-problem.ts";
import type { CoordinateSystemState } from "./command.ts";
import { definitionOf, targetOf, type RefField } from "./draft.ts";

const CODE = "HC-COORDSYS";

/** What the engine holds against the current values, or against the ones OK was pressed with; null: nothing. */
export function problemOfState(state: CoordinateSystemState): Problem | null {
  if (state.failure?.kind === "rejected") return state.failure.problem;
  return state.view.step?.state === "error" ? (state.view.step.problem ?? null) : null;
}

/** The hint of the field the next click goes to. */
const HINT = { origin: "hintOrigin", xAxis: "hintXAxis", secondAxis: "hintSecondAxis", xPoint: "hintXPoint", planePoint: "hintPlanePoint" } as const satisfies Readonly<Record<RefField, string>>;

export function dialogMessage(t: Translate, state: CoordinateSystemState): DialogMessage {
  if (state.view.invalid !== null) return { text: t("steps.coordinateSystem.notBefore"), problem: true };
  if (definitionOf(state.draft) !== null) {
    if (state.view.pending) return { text: t("steps.coordinateSystem.pending"), problem: false };
    if (state.view.step?.state === "ok" || state.view.step?.state === "warning") return { text: t("steps.coordinateSystem.ready"), problem: false };
  }
  return { text: t(`steps.coordinateSystem.${HINT[targetOf(state.draft, state.aimed)]}`), problem: false };
}

/** Every message the line under the fields can show, so the longest one never moves a row. */
export function messageReserve(t: Translate): string[] {
  return [
    ...Object.values(HINT).map((key) => t(`steps.coordinateSystem.${key}`)),
    ...(["notBefore", "pending", "ready", "referenceLost", "referenceAmbiguous"] as const).map((key) => t(`steps.coordinateSystem.${key}`)),
    ...endedBodyReserve(t),
  ];
}

/** OK works: every reference is chosen and can stand here, and the engine did not refuse these values. */
export function canConfirm(state: CoordinateSystemState): boolean {
  return definitionOf(state.draft) !== null && state.view.invalid === null && state.view.step?.state !== "error" && !state.confirming;
}

/** What a field says when its reference is gone, cannot be told from its pieces, or stands on a step that failed; null: nothing is wrong with it. */
export function lostReference(t: Translate, state: CoordinateSystemState, field: RefField, doc: Pick<HalfCubeDocument, "timeline" | "components">): { text: string; kind: "lost" | "ambiguous" } | null {
  const problem = problemOfState(state);
  const ref = state.draft.refs[field];
  if (!problem || !ref) return null;
  const lost = { text: t("steps.coordinateSystem.referenceLost"), kind: "lost" as const };
  // The engine names the field a reference sits in; an earlier step that failed or ended a body is named itself.
  const named = problem.reference?.field === `definition.${field}`;
  if (problem.code === "reference_lost") return named ? lost : null;
  if (problem.code === "reference_ambiguous") return named ? { text: t("steps.coordinateSystem.referenceAmbiguous"), kind: "ambiguous" } : null;
  return namesReferenceSteps(problem, [ref], doc) ? { ...lost, text: endedBodyWords(t, doc, problem) ?? lost.text } : null;
}

/** The notice under the dialog: the engine refused the values, or it did not answer. Null while all is well. */
export function failureNotice(t: Translate, state: CoordinateSystemState, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure | null {
  if (state.phase === "idle") return null;
  const headline = t(state.mode === "edit" ? "steps.coordinateSystem.failedEditTitle" : "steps.coordinateSystem.failedTitle");
  const { failure, view } = state;
  const error = failure?.kind === "engine" ? failure.error : failure ? null : view.error;
  if (error) return { headline, code: `${CODE}-ENGINE`, details: [{ kind: "text", text: t("steps.coordinateSystem.engineText") }, { kind: "code", text: error.message, copyOnly: true }] };
  if (failure?.kind === "invalid") return { headline, code: `${CODE}-INVALID`, details: [{ kind: "code", text: failure.message }] };
  const problem = problemOfState(state);
  if (!problem) return null;
  // datum_degenerate names its cause in problem.reason (axes too close in direction, points in one place or on one line): the texts of the problem itself.
  const reason = problemText(t, problem, (id) => stepNameOf(t, doc, id), { settings: doc.settings, decimalComma });
  return { headline, reason, code: `${CODE}-${problem.code.toUpperCase()}`, details: [{ kind: "code", text: problem.message, copyOnly: true }] };
}

/** The room under the dialog for the folded notice. */
export const failureReserve = (t: Translate): { headline: string; code: string }[] =>
  failureReserveOf(CODE, { problem: [t("steps.coordinateSystem.failedTitle"), t("steps.coordinateSystem.failedEditTitle")] });
