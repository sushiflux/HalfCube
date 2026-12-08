// The words and rules of the construction dialogs (plane, axis and point) that need no React: the fields as data for the shared frame, the message
// under them, whether OK works, and the failure notice. Pure functions, run in Node; the hook (use-datum-step.tsx) only wires them.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { problemText, quantityErrorText } from "../../model/index.ts";
import { chainOf, chainTexts } from "../common/chain-pick.ts";
import { quantityReserve } from "../common/message-reserve.ts";
import { chosenTexts, failureReserveOf, geomPickField, type DialogMessage, type FeatureFailure, type FieldSpec, type GeomWords } from "../../ui/feature-dialog/index.ts";
import type { ValueNames } from "../../ui/value-field-model.ts";
import type { DatumState } from "./datum-command.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import { crossingBuildable, crossingChoice } from "./crossing-model.ts";
import { hasOriginPoint, hasPath, hasWhich, pointKeys, slotChosen, slotsOf, typeOfMethod, valueOf, type DatumMethod, type DatumValue, type PathMode, type RefKey, type SlotKey } from "./methods.ts";

/** The words of the references in the fields: names of bodies and steps from the document, the frame's words for the rest. */
export function datumWords(t: Translate, doc: Pick<HalfCubeDocument, "timeline" | "components">): GeomWords {
  return stepGeomWords(t, doc);
}

/** The step kind of the dialog (the texts of the dialog are the kind's). */
export type DatumKind = "constructionPlane" | "constructionAxis" | "constructionPoint";
const kindOf = (method: DatumMethod): DatumKind => typeOfMethod(method);

/** The text keys of a slot: its row name, its empty text and its tooltip. */
type SlotTexts = { label: string; empty: string; tip: string };

function slotTexts(t: Translate, key: SlotKey, kind: DatumKind, method: DatumMethod): SlotTexts {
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
    case "point":
      // One point beside a face or a curve (a plane or an axis), or the one the point is made at.
      if (kind === "constructionPoint") return { label: t("steps.constructionPoint.point"), empty: t("steps.constructionPoint.noPoint"), tip: t("steps.constructionPoint.pointTip") };
      if (kind === "constructionAxis") return { label: t("steps.constructionAxis.point"), empty: t("steps.constructionAxis.noPoint"), tip: t("steps.constructionAxis.pointOneTip") };
      return { label: t("steps.constructionPlane.point"), empty: t("steps.constructionPlane.noPoint"), tip: t("steps.constructionPlane.pointOneTip") };
    case "plane":
      if (kind === "constructionPoint") return { label: t("steps.constructionPoint.plane"), empty: t("steps.constructionPoint.noPlane"), tip: t("steps.constructionPoint.planeTip") };
      return { label: t("steps.constructionPlane.plane"), empty: t("steps.constructionPlane.noPlane"), tip: t("steps.constructionPlane.planeTip") };
    case "plane1":
    case "plane2":
    case "plane3": {
      if (kind === "constructionPoint") {
        const label = key === "plane1" ? t("steps.constructionPoint.plane1") : key === "plane2" ? t("steps.constructionPoint.plane2") : t("steps.constructionPoint.plane3");
        return { label, empty: t("steps.constructionPoint.noPlane"), tip: t("steps.constructionPoint.planeTip") };
      }
      if (kind === "constructionAxis") {
        return { label: t(key === "plane1" ? "steps.constructionAxis.plane1" : "steps.constructionAxis.plane2"), empty: t("steps.constructionAxis.noPlane"), tip: t("steps.constructionAxis.planeTip") };
      }
      return { label: t(key === "plane1" ? "steps.constructionPlane.plane1" : "steps.constructionPlane.plane2"), empty: t("steps.constructionPlane.noPlane"), tip: t("steps.constructionPlane.planeTip") };
    }
    case "axis":
      return { label: t("steps.constructionPlane.axis"), empty: t("steps.constructionPlane.noAxis"), tip: t("steps.constructionPlane.axisTip") };
    case "face":
      if (kind === "constructionPlane") {
        return { label: t("steps.constructionPlane.face"), empty: t("steps.constructionPlane.noFace"), tip: t(method === "tangentAngle" ? "steps.constructionPlane.faceRoundTip" : "steps.constructionPlane.faceTip") };
      }
      return { label: t("steps.constructionAxis.face"), empty: t("steps.constructionAxis.noFace"), tip: t(method === "normalToFace" ? "steps.constructionAxis.faceAnyTip" : "steps.constructionAxis.faceTip") };
    case "edge":
      return { label: t("steps.constructionAxis.edge"), empty: t("steps.constructionAxis.noEdge"), tip: t("steps.constructionAxis.edgeTip") };
    case "curve":
      if (kind === "constructionPoint") return { label: t("steps.constructionPoint.curve"), empty: t("steps.constructionPoint.noCurve"), tip: t("steps.constructionPoint.curveTip") };
      return { label: t("steps.constructionPlane.curve"), empty: t("steps.constructionPlane.noCurve"), tip: t("steps.constructionPlane.curveTip") };
    case "curve1":
    case "curve2":
      return { label: t(key === "curve1" ? "steps.constructionPoint.curve1" : "steps.constructionPoint.curve2"), empty: t("steps.constructionPoint.noCurve"), tip: t("steps.constructionPoint.curveTip") };
    case "line1":
    case "line2":
      return { label: t(key === "line1" ? "steps.constructionPlane.line1" : "steps.constructionPlane.line2"), empty: t("steps.constructionPlane.noLine"), tip: t("steps.constructionPlane.lineTip") };
    case "path":
      return { label: pathText(t, kind, "path"), empty: pathText(t, kind, "noPath"), tip: pathText(t, kind, "pathTip") };
  }
}

/** The words of a way along a path and of a number with a distance, which a plane and a point both have (each in its own kind's texts). */
type PathTextKey = "path" | "noPath" | "pathTip" | "position" | "positionLabel" | "positionFraction" | "positionDistance" | "positionTip" | "fraction" | "fractionLabel" | "distance" | "distanceLabel" | "flip" | "flipTip" | "fractionRange" | "distanceRange";

const PATH_KEYS: Readonly<Record<"constructionPlane" | "constructionPoint", Readonly<Record<PathTextKey, MessageKey>>>> = {
  constructionPlane: {
    path: "steps.constructionPlane.path",
    noPath: "steps.constructionPlane.noPath",
    pathTip: "steps.constructionPlane.pathTip",
    position: "steps.constructionPlane.position",
    positionLabel: "steps.constructionPlane.positionLabel",
    positionFraction: "steps.constructionPlane.positionFraction",
    positionDistance: "steps.constructionPlane.positionDistance",
    positionTip: "steps.constructionPlane.positionTip",
    fraction: "steps.constructionPlane.fraction",
    fractionLabel: "steps.constructionPlane.fractionLabel",
    distance: "steps.constructionPlane.distance",
    distanceLabel: "steps.constructionPlane.distanceLabel",
    flip: "steps.constructionPlane.flip",
    flipTip: "steps.constructionPlane.flipTip",
    fractionRange: "steps.constructionPlane.fractionRange",
    distanceRange: "steps.constructionPlane.distanceRange",
  },
  constructionPoint: {
    path: "steps.constructionPoint.path",
    noPath: "steps.constructionPoint.noPath",
    pathTip: "steps.constructionPoint.pathTip",
    position: "steps.constructionPoint.position",
    positionLabel: "steps.constructionPoint.positionLabel",
    positionFraction: "steps.constructionPoint.positionFraction",
    positionDistance: "steps.constructionPoint.positionDistance",
    positionTip: "steps.constructionPoint.positionTip",
    fraction: "steps.constructionPoint.fraction",
    fractionLabel: "steps.constructionPoint.fractionLabel",
    distance: "steps.constructionPoint.distance",
    distanceLabel: "steps.constructionPoint.distanceLabel",
    flip: "steps.constructionPoint.flip",
    flipTip: "steps.constructionPoint.flipTip",
    fractionRange: "steps.constructionPoint.fractionRange",
    distanceRange: "steps.constructionPoint.distanceRange",
  },
};

/** A word of the path texts in the kind's own file; an axis has no path (it falls back to the plane's words, never shown). */
function pathText(t: Translate, kind: DatumKind, key: PathTextKey, params?: Record<string, string | number>): string {
  return t(PATH_KEYS[kind === "constructionPoint" ? "constructionPoint" : "constructionPlane"][key], params);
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
    case "threePoints":
      return t("steps.constructionPlane.toolThreePoints");
    case "tangent":
      return t("steps.constructionPlane.toolTangent");
    case "tangentAngle":
      return t("steps.constructionPlane.toolTangentAngle");
    case "normalToCurve":
      return t("steps.constructionPlane.toolNormalToCurve");
    case "twoLines":
      return t("steps.constructionPlane.toolTwoLines");
    case "planeAlongPath":
      return t("steps.constructionPlane.toolAlongPath");
    case "faceAxis":
      return t("steps.constructionAxis.toolFaceAxis");
    case "edge":
      return t("steps.constructionAxis.toolEdge");
    case "twoPoints":
      return t("steps.constructionAxis.toolTwoPoints");
    case "normalToFace":
      return t("steps.constructionAxis.toolNormalToFace");
    case "twoPlanes":
      return t("steps.constructionAxis.toolTwoPlanes");
    case "vertex":
      return t("steps.constructionPoint.toolVertex");
    case "at":
      return t("steps.constructionPoint.toolAt");
    case "twoCurves":
      return t("steps.constructionPoint.toolTwoCurves");
    case "threePlanes":
      return t("steps.constructionPoint.toolThreePlanes");
    case "curvePlane":
      return t("steps.constructionPoint.toolCurvePlane");
    case "pointAlongPath":
      return t("steps.constructionPoint.toolAlongPath");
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
    case "threePoints":
      return t("steps.constructionPlane.hintThreePoints");
    case "tangent":
      return t("steps.constructionPlane.hintTangent");
    case "tangentAngle":
      return t("steps.constructionPlane.hintTangentAngle");
    case "normalToCurve":
      return t("steps.constructionPlane.hintNormalToCurve");
    case "twoLines":
      return t("steps.constructionPlane.hintTwoLines");
    case "planeAlongPath":
      return t("steps.constructionPlane.hintAlongPath");
    case "faceAxis":
      return t("steps.constructionAxis.hintFaceAxis");
    case "edge":
      return t("steps.constructionAxis.hintEdge");
    case "twoPoints":
      return t("steps.constructionAxis.hintTwoPoints");
    case "normalToFace":
      return t("steps.constructionAxis.hintNormalToFace");
    case "twoPlanes":
      return t("steps.constructionAxis.hintTwoPlanes");
    case "vertex":
      return t("steps.constructionPoint.hintVertex");
    case "at":
      return t("steps.constructionPoint.hintAt");
    case "twoCurves":
      return t("steps.constructionPoint.hintTwoCurves");
    case "threePlanes":
      return t("steps.constructionPoint.hintThreePlanes");
    case "curvePlane":
      return t("steps.constructionPoint.hintCurvePlane");
    case "pointAlongPath":
      return t("steps.constructionPoint.hintAlongPath");
  }
}

/** Every reference the method needs is chosen. */
export const allChosen = (state: Pick<DatumState, "method" | "refs">): boolean => state.method !== null && slotsOf(state.method).every((s) => slotChosen(state.refs, s));

/**
 * What is wrong with the number of a way along a path though it reads: a share outside 0 to 1, or a distance below 0 (the engine fails a position
 * beyond the end of the path itself, it knows the length). Null: nothing, or the method has no position.
 */
export function positionProblem(state: Pick<DatumState, "method" | "value" | "extras">): "fractionRange" | "distanceRange" | null {
  const { method, value, extras } = state;
  if (method === null || !hasPath(method) || value === null || !value.ok) return null;
  if (extras.position === "fraction") return value.value.value < 0 || value.value.value > 1 ? "fractionRange" : null;
  return value.value.value < 0 ? "distanceRange" : null;
}

/** OK works: every reference is chosen, the value reads, the values may stand at this place and no OK is on its way. */
export function canConfirm(state: DatumState): boolean {
  return (
    state.phase === "dialog" &&
    allChosen(state) &&
    (state.value === null || state.value.ok) &&
    positionProblem(state) === null &&
    (state.method === null || !hasWhich(state.method) || (state.whichOk && crossingBuildable(crossingChoice(state)))) &&
    state.view.invalid === null &&
    !state.confirming
  );
}

/** What the line under the crossing bar says: the chosen crossing, that there is only one, or why the choice does not work; null while the count is unknown. */
function crossingMessage(t: Translate, method: DatumMethod, state: Pick<DatumState, "whichText" | "whichOk" | "view">): DialogMessage | null {
  const choice = crossingChoice(state);
  const curve = method === "curvePlane";
  switch (choice.kind) {
    case "ok":
      return { text: t(curve ? "steps.constructionPoint.whichPickedCurve" : "steps.constructionPoint.whichPicked", { k: choice.k ?? 0, count: choice.n ?? 0 }), problem: false };
    case "one":
      return { text: t(curve ? "steps.constructionPoint.whichOnlyOneCurve" : "steps.constructionPoint.whichOnlyOne"), problem: false };
    case "none":
      return { text: t("steps.constructionPoint.whichNoneLine"), problem: true };
    case "tooLarge":
      return { text: t("steps.constructionPoint.whichTooLarge", { k: choice.k ?? 0, count: choice.n ?? 0 }), problem: true };
    case "unknown":
      return null;
  }
}

/** The kind of number a value is for the words of an unreadable text (a share has no unit: the length's words fit). */
const errorKindOf = (spec: DatumValue): "length" | "angle" => (spec.kind === "angle" ? "angle" : "length");

/** The message under the fields: a value that does not read, references that cannot stand here, the state of the preview, or the hint of the method. */
export function datumMessage(t: Translate, state: DatumState, decimalComma: boolean): DialogMessage {
  const method = state.method;
  if (method === null) return { text: "", problem: false };
  const kind = kindOf(method);
  const spec = valueOf(method, state.extras.position);
  if (spec && state.value && !state.value.ok && state.touched) return { text: quantityErrorText(t, state.value, errorKindOf(spec), decimalComma), problem: true };
  const range = positionProblem(state);
  if (range) return { text: pathText(t, kind, range), problem: true };
  if (hasWhich(method) && !state.whichOk) return { text: t("steps.constructionPoint.whichInvalid"), problem: true };
  if (state.view.invalid !== null) return { text: t(`steps.${kind}.notBefore`), problem: true };
  if (!allChosen(state)) return { text: methodHint(t, method), problem: false };
  if (state.view.pending) return { text: t(`steps.${kind}.pending`), problem: false };
  if (hasWhich(method)) {
    // The way with several crossings says which one is chosen, or why the choice cannot be built (the engine's own reason stands under the window).
    const said = crossingMessage(t, method, state);
    if (said) return said;
  }
  if (state.view.step?.state === "ok" || state.view.step?.state === "warning") return { text: t(`steps.${kind}.ready`), problem: false };
  return { text: methodHint(t, method), problem: false };
}

/**
 * The notice of a step that built with a warning (the point lies beyond the end of the curve): the problem in the words of the language, shown under the
 * dialog without blocking anything, OK stays possible. Null while the step has no warning, or while another preview is on its way and the answer is old.
 */
export function datumWarning(t: Translate, state: DatumState, doc: HalfCubeDocument, decimalComma: boolean): string | null {
  const step = state.view.step;
  if (state.method === null || state.view.pending || state.view.invalid !== null || step?.state !== "warning" || !step.problem) return null;
  const name = (id: string) => doc.timeline.find((f) => f.id === id)?.name ?? id;
  try {
    return problemText(t, step.problem, name, { settings: doc.settings, decimalComma });
  } catch {
    return step.problem.message;
  }
}

/** The first sentence of a text (up to the first full stop that is followed by a new sentence), and the rest; the whole text and an empty rest when it has one sentence. */
export function firstSentence(text: string): { lead: string; rest: string } {
  const m = /^(.*?[.!?])(?=\s+[A-ZÄÖÜ„"(]|$)/s.exec(text.trim());
  const lead = m?.[1] ?? text.trim();
  return { lead, rest: text.trim().slice(lead.length).trim() };
}

/**
 * The card under the dialog for a step that built with a remark: a headline that says what was built and the first sentence of the remark, the code,
 * and behind the arrow the rest of the remark and the engine's own line for the copy button. Null where `datumWarning` is (no remark, or an answer that is old).
 */
export function datumWarningNotice(t: Translate, state: DatumState, doc: HalfCubeDocument, decimalComma: boolean): (FeatureFailure & { testId: string }) | null {
  const text = datumWarning(t, state, doc, decimalComma);
  const problem = state.view.step?.problem;
  if (text === null || !problem || state.method === null) return null;
  const { lead, rest } = firstSentence(text);
  return {
    headline: `${t(`steps.${kindOf(state.method)}.warnedTitle`)}: ${lead}`,
    code: `HC-CONSTRUCT-${problem.code.toUpperCase()}`,
    details: [...(rest === "" ? [] : [{ kind: "text" as const, text: rest }]), { kind: "code" as const, text: problem.message, copyOnly: true }],
    testId: "construction-warning",
  };
}

/** Every message the dialog of a method can show, for the room under the fields: the hint, the states of the preview and what its number says when it does not read. */
export function messageReserve(t: Translate, method: DatumMethod, decimalComma: boolean): string[] {
  const kind = kindOf(method);
  // A way along a path can show either number; the others only the one they have.
  const values = hasPath(method) ? [valueOf(method, "fraction"), valueOf(method, "distance")] : [valueOf(method)];
  const kinds = [...new Set(values.flatMap((v) => (v ? [errorKindOf(v)] : [])))];
  return [
    methodHint(t, method),
    t(`steps.${kind}.notBefore`),
    t(`steps.${kind}.pending`),
    t(`steps.${kind}.ready`),
    ...(hasPath(method) ? [pathText(t, kind, "fractionRange"), pathText(t, kind, "distanceRange")] : []),
    ...(hasWhich(method) ? crossingReserve(t) : []),
    ...(kinds.length > 0 ? quantityReserve(t, kinds, decimalComma) : []),
  ];
}

/** Every line the crossing bar can put under itself, with the longest numbers a crossing can have (the number of a crossing is at most 9999). */
function crossingReserve(t: Translate): string[] {
  const long = { k: 9999, count: 9999 };
  return [
    t("steps.constructionPoint.whichInvalid"),
    t("steps.constructionPoint.whichPicked", long),
    t("steps.constructionPoint.whichPickedCurve", long),
    t("steps.constructionPoint.whichOnlyOne"),
    t("steps.constructionPoint.whichOnlyOneCurve"),
    t("steps.constructionPoint.whichNoneLine"),
    t("steps.constructionPoint.whichTooLarge", long),
  ];
}

/**
 * The room under the dialog for the folded notice of a failure of this method's kind, in the active language: its two headlines (a new step,
 * an edited one) with the longest code (FeatureDialogPanel `failureReserve`).
 */
export function datumFailureReserve(t: Translate, method: DatumMethod): { headline: string; code: string }[] {
  const kind = kindOf(method);
  const failures = failureReserveOf("HC-CONSTRUCT", { problem: [t(`steps.${kind}.failedTitle`), t(`steps.${kind}.failedEditTitle`)] });
  // The one remark a construction step can build with today (the point lies beyond the end of the curve) takes the room of its card from the start too,
  // so the card appearing moves nothing.
  if (method !== "normalToCurve") return failures;
  const lead = firstSentence(t("model.problem.datum_point_beyond_curve", { distance: "9.999,99 mm" })).lead;
  return [...failures, { headline: `${t(`steps.${kind}.warnedTitle`)}: ${lead}`, code: "HC-CONSTRUCT-DATUM_POINT_BEYOND_CURVE" }];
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

/** What the dialog does besides choosing references and typing the number. */
export interface DatumFieldActions {
  clear: (key: RefKey) => void;
  /** Takes the whole path out. */
  clearPath: () => void;
  originPoint: () => void;
  number: NumberFieldContext;
  setPosition: (mode: PathMode) => void;
  setFlip: (flip: boolean) => void;
  setWhichText: (text: string) => void;
}

/**
 * The bar that pages through the crossings: back, "3 von 10", forward, in a circle. The number is the command's text (counted from 1); the buttons only
 * ever hand it a number that exists, so a number that is no crossing is never stored through the bar (the command refuses one that reaches it in
 * another way, see DatumCommand.confirm). A count that is not known yet, one crossing and none leave both buttons off.
 */
function crossingField(t: Translate, state: DatumState, setWhichText: (text: string) => void): FieldSpec {
  const choice = crossingChoice(state);
  const k = choice.k === null ? "–" : String(choice.k);
  const of = (count: number | string) => t("steps.constructionPoint.whichOf", { count });
  const text = choice.kind === "none" ? t("steps.constructionPoint.whichNone") : `${k} ${of(choice.n ?? "–")}`;
  const announce =
    choice.kind === "none"
      ? t("steps.constructionPoint.whichNone")
      : choice.n === null
        ? t("steps.constructionPoint.whichAnnounceUnknown", { k })
        : t("steps.constructionPoint.whichAnnounce", { k, count: choice.n });
  const go = (target: number | null) => (target === null ? {} : { onPress: () => setWhichText(String(target)) });
  return {
    type: "browse",
    id: "which",
    label: t("steps.constructionPoint.which"),
    ariaLabel: t("steps.constructionPoint.whichGroup"),
    text,
    announce,
    reserve: [t("steps.constructionPoint.whichNone"), `9999 ${of(9999)}`, `– ${of("–")}`],
    prev: { label: t("steps.constructionPoint.whichPrev"), ...go(choice.prev) },
    next: { label: t("steps.constructionPoint.whichNext"), ...go(choice.next) },
    invalid: choice.kind === "none" || choice.kind === "tooLarge" || !state.whichOk,
    tip: t("steps.constructionPoint.whichTip"),
    testId: "construction-which",
  };
}

/** The words of the number field of a method's value: its row name and the accessible name of its input. */
function valueTexts(t: Translate, kind: DatumKind, spec: DatumValue, unitName: string): { label: string; aria: string } {
  if (spec.kind === "angle") return { label: t("steps.constructionPlane.angle"), aria: t("steps.constructionPlane.angleLabel") };
  if (spec.kind === "scalar") return { label: pathText(t, kind, "fraction"), aria: pathText(t, kind, "fractionLabel") };
  return { label: pathText(t, kind, "distance"), aria: pathText(t, kind, "distanceLabel", { unit: unitName }) };
}

/** The fields of the dialog: one selection field per reference, then what the way has besides (the position along a path, which crossing), then the number. */
export function datumFields(t: Translate, state: DatumState, words: GeomWords, actions: DatumFieldActions): FieldSpec[] {
  const method = state.method;
  if (method === null) return [];
  const kind = kindOf(method);
  const out: FieldSpec[] = slotsOf(method).flatMap((slot): FieldSpec[] => {
    const texts = slotTexts(t, slot.key, kind, method);
    if (slot.key === "path") {
      const chain = chainOf(state.refs.path ?? []);
      return [
        geomPickField({
          id: "path",
          label: texts.label,
          want: slot.want,
          multiple: true,
          chosen: chainTexts(chain, words),
          emptyText: texts.empty,
          tip: texts.tip,
          testId: "construction-path",
          ...(chain.length > 0 ? { onClear: actions.clearPath } : {}),
        }),
      ];
    }
    const key = slot.key;
    const ref = state.refs[key];
    return [
      geomPickField({
        id: key,
        label: texts.label,
        want: slot.want,
        ...(slot.corner ? { corner: true } : {}),
        chosen: chosenTexts([ref], words),
        emptyText: texts.empty,
        tip: texts.tip,
        testId: `construction-${key}`,
        ...(ref ? { onClear: () => actions.clear(key) } : {}),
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
  if (hasPath(method)) {
    // How the position is given: a share of the path (the start) or a distance from its start. The number below follows the choice.
    out.push({
      type: "choice",
      id: "position",
      label: pathText(t, kind, "position"),
      ariaLabel: pathText(t, kind, "positionLabel"),
      value: state.extras.position,
      onChange: (mode) => actions.setPosition(mode === "distance" ? "distance" : "fraction"),
      options: [
        { value: "fraction", label: pathText(t, kind, "positionFraction"), testId: "construction-position-fraction", tip: pathText(t, kind, "positionTip") },
        { value: "distance", label: pathText(t, kind, "positionDistance"), testId: "construction-position-distance", tip: pathText(t, kind, "positionTip") },
      ],
    });
  }
  const spec = valueOf(method, state.extras.position);
  if (spec) {
    const n = actions.number;
    const texts = valueTexts(t, kind, spec, n.unitName);
    const invalid = (state.value !== null && !state.value.ok && state.touched) || positionProblem(state) !== null;
    out.push({
      type: spec.kind === "scalar" ? "number" : spec.kind,
      id: spec.field,
      label: texts.label,
      value: state.text,
      onChange: n.onText,
      unit: spec.kind === "angle" ? "°" : spec.kind === "scalar" ? "" : n.unit,
      ariaLabel: texts.aria,
      invalid,
      primary: true,
      testId: `construction-${spec.field}`,
      decimal: n.decimalComma ? "comma" : "point",
      ...(n.names ? { names: n.names } : {}),
    });
  }
  if (hasPath(method)) {
    out.push({
      type: "check",
      id: "flip",
      // The check box says it all; a row name that repeated its words would show "Pfad umkehren" twice.
      label: "",
      text: pathText(t, kind, "flip"),
      checked: state.extras.flip,
      onChange: actions.setFlip,
      tip: pathText(t, kind, "flipTip"),
      testId: "construction-flip",
    });
  }
  if (hasWhich(method)) out.push(crossingField(t, state, actions.setWhichText));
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
