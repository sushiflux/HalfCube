// The dialog of a wall step (rib or web): its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it.
// The curves (chosen with clicks in the view), the thickness (10 mm to start, selected), the side, the direction, an optional depth, and the body the
// wall is joined to. Every row has its room from the start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { unitLabelOf } from "../../document/display.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { lengthUnitOf } from "../../document/units.ts";
import type { GeomRef, HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { sketchElementName, stepGeomWords, stepNameOf } from "../common/geom-words.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, geomRefText, type DialogMessage, type FieldSpec, type GeomWords } from "../../ui/feature-dialog/index.ts";
import type { CommandFailure, WallCommand, WallState } from "./command.ts";
import type { WallField } from "./form.ts";
import { failureText, messageReserve, invalidWords } from "./messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { endedBodyOf, failedProblem, namesReferenceSteps } from "../common/reference-problem.ts";
import { WALL_DIRECTIONS, WALL_SIDES, WALLS, type WallDirection, type WallSide, type WallType } from "./spec.ts";

export interface WallPanelProps {
  type: WallType;
  command: WallCommand;
  state: WallState;
  doc: HalfCubeDocument;
}

/** What the field says for a stored curve: its sketch and the curve by its name ("Skizze2 · Linie 5"), or "Kante · <body>" for an edge of a body. */
export function curveText(t: Translate, geom: GeomRef, doc: HalfCubeDocument): string {
  const words: GeomWords = {
    ...stepGeomWords(t, doc),
    sketchName: (sketch, curve) => t("steps.wall.curveChosen", { sketch: stepNameOf(t, doc, sketch), curve: sketchElementName(t, doc, sketch, curve) }),
  };
  return geomRefText(geom, words);
}

const lostCodes = new Set(["reference_lost", "reference_ambiguous", "reference_unsuitable"]);
const curvesLostIn = (failure: CommandFailure | null): boolean => failure?.kind === "preview" && lostCodes.has(failure.problem.code) && failure.problem.code !== "reference_unsuitable";

export function WallPanel({ type, command, state, doc }: WallPanelProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const spec = WALLS[type];
  const comma = usesDecimalComma(language);
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const scopeOf = (field: WallField) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, [field]));
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const errorOf = (key: WallField) => state.errors.find((e) => e.key === key);
  const nameOf = (key: WallField): string => t(key === "thickness" ? "steps.wall.thickness" : "steps.wall.depth");

  // The words of a field that does not read, once the user has used the form.
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (!first) return null;
    const p = first.parse;
    if (p.error === "zero") return t("steps.wall.errorZero", { name: nameOf(first.key) });
    if (p.error === "notPositive") return t("steps.wall.errorPositive", { name: nameOf(first.key) });
    return quantityErrorText(t, p, "length", comma);
  })();
  // Nothing chosen yet is what the pick fields say; it is not a problem to scold about.
  const why = state.invalid?.kind === "noCurves" || state.invalid?.kind === "noBody" ? null : invalidWords(t, state.invalid);
  // An earlier step removed or used up a body: the curves that are edges of it are lost, and the body to join is gone.
  const problem = failedProblem(failure);
  const endedWords = endedBodyWords(t, doc, problem);
  const curvesEnded = endedWords !== null && namesReferenceSteps(problem, state.curves, doc);
  const targetEnded = endedWords !== null && state.body !== null && endedBodyOf(problem)?.body === state.body;
  const lost = curvesLostIn(failure) || curvesEnded;
  const hintText = `${t(`steps.${type}.curvesHint`)} ${t(state.direction === "inPlane" ? "steps.wall.hintInPlane" : "steps.wall.hintNormal")}`;
  const sideTip = (side: WallSide): string =>
    side === "symmetric" ? t("steps.wall.sideSymmetricTip") : state.direction === "inPlane" ? t(side === "one" ? "steps.wall.sideOneTipInPlane" : "steps.wall.sideOtherTipInPlane") : t(side === "one" ? "steps.wall.sideOneTipNormal" : "steps.wall.sideOtherTipNormal");
  const message: DialogMessage = {
    // Lost curves are said once, at their field.
    text: errorText ?? why ?? (targetEnded ? endedWords : null) ?? (state.side !== "symmetric" ? sideTip(state.side) : hintText),
    problem: errorText !== null || why !== null || targetEnded,
  };

  const lengthField = (key: WallField, primary: boolean, hidden?: boolean): FieldSpec => {
    const error = errorOf(key);
    const label = nameOf(key);
    return {
      type: "length",
      id: key,
      label,
      value: state.form.texts[key],
      onChange: (text) => command.setText(key, text),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.wall.fieldLabel", { name: label, unit }),
      invalid: state.touched && error !== undefined,
      names: { sign: "positive", settings, decimalComma: comma, scope: scopeOf(key) },
      primary,
      // The depth exists only once "Tiefe begrenzen" is ticked: the row opens right under the tick, it keeps no empty room before.
      ...(hidden !== undefined ? { hidden, collapse: true } : {}),
      testId: `${type}-${key}`,
      decimal: comma ? ("comma" as const) : ("point" as const),
    };
  };

  const sideLabel: Record<WallSide, string> = { symmetric: t("steps.wall.sideSymmetric"), one: t("steps.wall.sideOne"), other: t("steps.wall.sideOther") };
  const directionLabel: Record<WallDirection, string> = { inPlane: t("steps.wall.directionInPlane"), normal: t("steps.wall.directionNormal") };

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;

  const curvesField = geomPickField({
    id: "curves",
    label: t("steps.wall.curves"),
    want: "curve",
    multiple: true,
    chosen: state.curves.map((c) => curveText(t, c, doc)),
    emptyText: t("steps.wall.curvesNone"),
    onClear: () => command.setCurves([]),
    tip: t("steps.wall.curvesTip"),
    testId: `${type}-curves`,
    ...(lost ? { lost: { onRepick: () => command.setCurves([]), text: curvesEnded ? endedWords : t("steps.wall.curvesLost"), kind: "lost" as const } } : {}),
  });

  const fields: FieldSpec[] = [
    // Curves of sketches and edges of bodies (the field's default filter: "curve" and "edge").
    curvesField,
    lengthField("thickness", true),
    {
      type: "choice",
      id: "side",
      label: t("steps.wall.side"),
      ariaLabel: t("steps.wall.side"),
      value: state.side,
      onChange: (value) => command.setSide(value as WallSide),
      options: WALL_SIDES.map((side) => ({ value: side, label: sideLabel[side], testId: `${type}-side-${side}` })),
    },
    {
      type: "choice",
      id: "direction",
      label: t("steps.wall.direction"),
      ariaLabel: t("steps.wall.direction"),
      value: state.direction,
      onChange: (value) => command.setDirection(value as WallDirection),
      options: WALL_DIRECTIONS.map((direction) => ({ value: direction, label: directionLabel[direction], testId: `${type}-direction-${direction}` })),
    },
    {
      type: "check",
      id: "depthOn",
      label: t("steps.wall.depthLimit"),
      text: t("steps.wall.depthLimitText"),
      checked: state.form.depthOn,
      onChange: (on) => command.setDepthOn(on),
      testId: `${type}-depth-on`,
    },
    lengthField("depth", false, !state.form.depthOn),
    {
      type: "targets",
      id: "targets",
      label: t("featureDialog.targets.labelJoin"),
      operation: "join",
      ariaLabel: t("featureDialog.targets.label"),
      options: offered.map((id) => ({ id, name: bodyName(id) })),
      chosen: state.body ? [state.body] : [],
      onChange: (ids) => command.setBody(ids[0] ?? null),
      empty: { text: t("featureDialog.targets.none"), testId: `${type}-no-target` },
      testIdPrefix: `${type}-target`,
    },
  ];

  const canConfirm = state.errors.length === 0 && state.invalid === null && !state.confirming;
  const focusKey = state.curves.length > 0 ? `${state.curves.length}` : "";

  return (
    <FeatureDialogPanel id={type} failure={notice} failureReserve={failureReserve(t, "wall")}>
      <FeatureDialog
        id={type}
        title={t(`steps.${type}.title`)}
        glyph={spec.glyph}
        ariaLabel={t(`steps.${type}.dialogLabel`)}
        closeLabel={t(`steps.${type}.close`)}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, type, comma)}
        messageAfter="depth"
        focusKey={focusKey}
        canConfirm={canConfirm}
        confirming={state.confirming}
        pending={state.pending}
        mode={state.mode}
        onConfirm={() => command.confirm()}
        onCancel={() => command.cancel()}
      />
    </FeatureDialogPanel>
  );
}
