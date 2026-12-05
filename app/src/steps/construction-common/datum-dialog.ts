// The words and rules of the construction dialogs (plane, axis and point) that need no React: the fields as data for the shared frame, the message
// under them, whether OK works, and the failure notice. Pure functions, run in Node; the hook (use-datum-step.tsx) only wires them.
import type { GeomRef, HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText, quantityErrorText } from "../../model/index.ts";
import { quantityReserve } from "../common/message-reserve.ts";
import { chosenTexts, failureReserveOf, geomPickField, type DialogMessage, type FeatureFailure, type FieldSpec, type GeomWords } from "../../ui/feature-dialog/index.ts";
import type { ValueNames } from "../../ui/value-field-model.ts";
import type { DatumState } from "./datum-command.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import { hasOriginPoint, pointKeys, slotsOf, typeOfMethod, valueOf, type DatumMethod, type SlotKey } from "./methods.ts";

/** The words of the references in the fields: names of bodies and steps from the document, the frame's words for the rest. */
export function datumWords(t: Translate, doc: Pick<HalfCubeDocument, "timeline" | "components">): GeomWords {
  return stepGeomWords(t, doc);
}

/** The text keys of a slot: its row name, its empty text and its tooltip. */
type SlotTexts = { label: string; empty: string; tip: string };

function slotTexts(t: Translate, key: SlotKey, kind: DatumKind): SlotTexts {
  switch (key) {
    case "point1":
    case "point2":
    case "point3": {
      // The two points of an axis and the three of a plane have their own words (first, second, third point; the hint says what they make).
      if (kind === "constructionAxis") {
        return { label: t(key === "point1" ? "steps.constructionAxis.point1" : "steps.constructionAxis.point2"), empty: t("steps.constructionAxis.noPoint"), tip: t("steps.constructionAxis.pointTip") };
      }
      const label = key === "point1" ? t("steps.constructionPlane.point1") : key === "point2" ? t("steps.constructionPlane.point2") : t("steps.constructionPlane.point3");
      return { label, empty: t("steps.constructionPlane.noPoint"), tip: t("steps.constructionPlane.pointTip") };
    }
    case "vertex":
      return { label: t("steps.constructionPoint.vertex"), empty: t("steps.constructionPoint.noVertex"), tip: t("steps.constructionPoint.vertexTip") };
    case "plane":
      return { label: t("steps.constructionPlane.plane"), empty: t("steps.constructionPlane.noPlane"), tip: t("steps.constructionPlane.planeTip") };
    case "plane1":
      return { label: t("steps.constructionPlane.plane1"), empty: t("steps.constructionPlane.noPlane"), tip: t("steps.constructionPlane.planeTip") };
    case "plane2":
      return { label: t("steps.constructionPlane.plane2"), empty: t("steps.constructionPlane.noPlane"), tip: t("steps.constructionPlane.planeTip") };
    case "axis":
      return { label: t("steps.constructionPlane.axis"), empty: t("steps.constructionPlane.noAxis"), tip: t("steps.constructionPlane.axisTip") };
    case "face":
      return { label: t("steps.constructionAxis.face"), empty: t("steps.constructionAxis.noFace"), tip: t("steps.constructionAxis.faceTip") };
    case "edge":
      return { label: t("steps.constructionAxis.edge"), empty: t("steps.constructionAxis.noEdge"), tip: t("steps.constructionAxis.edgeTip") };
  }
}

/** The title of the dialog for a method: the name of its tool. */
export function methodTitle(t: Translate, method: DatumMethod): string {
  switch (method) {
    case "offset":
      return t("steps.constructionPlane.toolOffset");
    case "angle":
      return t("steps.constructionPlane.toolAngle");
    case "midplane":
      return t("steps.constructionPlane.toolMidplane");
    case "faceAxis":
      return t("steps.constructionAxis.toolFaceAxis");
    case "edge":
      return t("steps.constructionAxis.toolEdge");
    case "threePoints":
      return t("steps.constructionPlane.toolThreePoints");
    case "twoPoints":
      return t("steps.constructionAxis.toolTwoPoints");
    case "vertex":
      return t("steps.constructionPoint.toolVertex");
  }
}

function methodHint(t: Translate, method: DatumMethod): string {
  switch (method) {
    case "offset":
      return t("steps.constructionPlane.hintOffset");
    case "angle":
      return t("steps.constructionPlane.hintAngle");
    case "midplane":
      return t("steps.constructionPlane.hintMidplane");
    case "faceAxis":
      return t("steps.constructionAxis.hintFaceAxis");
    case "edge":
      return t("steps.constructionAxis.hintEdge");
    case "threePoints":
      return t("steps.constructionPlane.hintThreePoints");
    case "twoPoints":
      return t("steps.constructionAxis.hintTwoPoints");
    case "vertex":
      return t("steps.constructionPoint.hintVertex");
  }
}

/** The step kind of the dialog (the texts of the dialog are the kind's). */
export type DatumKind = "constructionPlane" | "constructionAxis" | "constructionPoint";
const kindOf = (method: DatumMethod): DatumKind => typeOfMethod(method);

/** Every reference the method needs is chosen. */
export const allChosen = (state: Pick<DatumState, "method" | "refs">): boolean => state.method !== null && slotsOf(state.method).every((s) => state.refs[s.key] !== undefined);

/** OK works: every reference is chosen, the value reads, the values may stand at this place and no OK is on its way. */
export function canConfirm(state: DatumState): boolean {
  return state.phase === "dialog" && allChosen(state) && (state.value === null || state.value.ok) && state.view.invalid === null && !state.confirming;
}

/** The message under the fields: a value that does not read, references that cannot stand here, the state of the preview, or the hint of the method. */
export function datumMessage(t: Translate, state: DatumState, decimalComma: boolean): DialogMessage {
  const method = state.method;
  if (method === null) return { text: "", problem: false };
  const kind = kindOf(method);
  const spec = valueOf(method);
  if (spec && state.value && !state.value.ok && state.touched) return { text: quantityErrorText(t, state.value, spec.kind, decimalComma), problem: true };
  if (state.view.invalid !== null) return { text: t(`steps.${kind}.notBefore`), problem: true };
  if (!allChosen(state)) return { text: methodHint(t, method), problem: false };
  if (state.view.pending) return { text: t(`steps.${kind}.pending`), problem: false };
  if (state.view.step?.state === "ok" || state.view.step?.state === "warning") return { text: t(`steps.${kind}.ready`), problem: false };
  return { text: methodHint(t, method), problem: false };
}

/** Every message the dialog of a method can show, for the room under the fields: the hint, the states of the preview and what its number says when it does not read. */
export function messageReserve(t: Translate, method: DatumMethod, decimalComma: boolean): string[] {
  const kind = kindOf(method);
  const value = valueOf(method);
  return [
    methodHint(t, method),
    t(`steps.${kind}.notBefore`),
    t(`steps.${kind}.pending`),
    t(`steps.${kind}.ready`),
    ...(value ? quantityReserve(t, [value.kind], decimalComma) : []),
  ];
}

/**
 * The room under the dialog for the folded notice of a failure of this method's kind, in the active language: its two headlines (a new step,
 * an edited one) with the longest code (FeatureDialogPanel `failureReserve`).
 */
export function datumFailureReserve(t: Translate, method: DatumMethod): { headline: string; code: string }[] {
  const kind = kindOf(method);
  return failureReserveOf("HC-CONSTRUCT", { problem: [t(`steps.${kind}.failedTitle`), t(`steps.${kind}.failedEditTitle`)] });
}

/** What the number field needs from the window. */
export interface NumberFieldContext {
  unit: string;
  unitName: string;
  decimalComma: boolean;
  onText: (text: string) => void;
  /** The formula names of the field, or null for plain numbers. */
  names: Omit<ValueNames, "kind"> | null;
}

/** The fields of the dialog: one selection field per reference, then the number (distance or angle) when the method has one. */
export function datumFields(
  t: Translate,
  state: DatumState,
  words: GeomWords,
  actions: { clear: (key: SlotKey) => void; originPoint: () => void; number: NumberFieldContext },
): FieldSpec[] {
  const method = state.method;
  if (method === null) return [];
  const out: FieldSpec[] = slotsOf(method).flatMap((slot): FieldSpec[] => {
    const texts = slotTexts(t, slot.key, kindOf(method));
    const ref: GeomRef | undefined = state.refs[slot.key];
    return [
      geomPickField({
        id: slot.key,
        label: texts.label,
        want: slot.want,
        ...(slot.corner ? { corner: true } : {}),
        chosen: chosenTexts([ref], words),
        emptyText: texts.empty,
        tip: texts.tip,
        testId: `construction-${slot.key}`,
        ...(ref ? { onClear: () => actions.clear(slot.key) } : {}),
      }),
    ];
  });
  if (pointKeys(method).length > 0) {
    // The origin point is also clicked in the view (reserved id "origin:point"); the choice below is the shortcut that needs no view (the origin axes have no row, they are clicked like any other axis).
    out.push({
      type: "choice",
      id: "originPoint",
      label: t("steps.constructionPlane.originPoint"),
      ariaLabel: t("steps.constructionPlane.originPoint"),
      value: hasOriginPoint(method, state.refs) ? "origin" : "",
      onChange: () => actions.originPoint(),
      options: [{ value: "origin", label: t("main.tree.origin"), testId: "construction-origin-point" }],
    });
  }
  const spec = valueOf(method);
  if (spec) {
    const n = actions.number;
    const angle = spec.kind === "angle";
    const invalid = state.value !== null && !state.value.ok && state.touched;
    out.push({
      type: angle ? "angle" : "length",
      id: spec.field,
      label: t(angle ? "steps.constructionPlane.angle" : "steps.constructionPlane.distance"),
      value: state.text,
      onChange: n.onText,
      unit: angle ? "°" : n.unit,
      ariaLabel: angle ? t("steps.constructionPlane.angleLabel") : t("steps.constructionPlane.distanceLabel", { unit: n.unitName }),
      invalid,
      primary: true,
      testId: `construction-${spec.field}`,
      decimal: n.decimalComma ? "comma" : "point",
      ...(n.names ? { names: n.names } : {}),
    });
  }
  return out;
}

/**
 * The notice under the dialog: the engine refused OK or the preview of the current values failed (the problem in the words of the language,
 * the engine's own sentence only for the copy button), or the engine did not answer. Null while all is well.
 */
export function failureText(t: Translate, state: DatumState, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure | null {
  const method = state.method;
  if (method === null) return null;
  const kind = kindOf(method);
  const headline = t(state.mode === "edit" ? `steps.${kind}.failedEditTitle` : `steps.${kind}.failedTitle`);
  const failure = state.failure;
  if (failure?.kind === "engine" || (!failure && state.view.error)) {
    const error = failure?.kind === "engine" ? failure.error : state.view.error!;
    return { headline, code: "HC-CONSTRUCT-ENGINE", details: [{ kind: "text", text: t(`steps.${kind}.engineText`) }, { kind: "code", text: error.message, copyOnly: true }] };
  }
  if (failure?.kind === "invalid") return { headline, code: "HC-CONSTRUCT-INVALID", details: [{ kind: "code", text: failure.message }] };
  const problem = failure?.kind === "rejected" ? failure.problem : state.view.step?.state === "error" ? state.view.step.problem : undefined;
  if (!problem) return null;
  const name = (id: string) => doc.timeline.find((f) => f.id === id)?.name ?? id;
  let reason: string;
  try {
    reason = problemText(t, problem, name, { settings: doc.settings, decimalComma });
  } catch {
    reason = problem.message;
  }
  return { headline, reason, code: `HC-CONSTRUCT-${problem.code.toUpperCase()}`, details: [{ kind: "code", text: problem.message, copyOnly: true }] };
}
