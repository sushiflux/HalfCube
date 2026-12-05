// The dialog of the scale step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The bodies
// are chosen with clicks in the view, then the reference point that stays where it is (the origin until another is chosen), then one factor for all
// axes or one per axis. Every row has its room from the start, so nothing moves when a hint, a problem or a preview appears; only the switch between
// "uniform" and "per axis" changes the rows on purpose (one factor row becomes three).
import { useMemo } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { fieldErrorText } from "../../model/index.ts";
import { chosenTexts, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { bodyNameOf, stepGeomWords } from "../common/geom-words.ts";
import { failedProblem, namesObjectSteps, namesReferenceSteps, referenceProblemOf } from "../common/reference-problem.ts";
import type { ScaleCommand, ScaleState } from "./command.ts";
import { fieldPath, type FieldKey } from "./form.ts";
import { failureReserve, failureText, invalidWords, messageReserve, minFactorText } from "./messages.ts";
import { SCALE_AXES, SCALE_GLYPH, SCALE_MODES, type ScaleMode } from "./spec.ts";

export interface ScalePanelProps {
  command: ScaleCommand;
  state: ScaleState;
  doc: HalfCubeDocument;
}

const MODE_KEY: Readonly<Record<ScaleMode, "modeUniform" | "modeAxes">> = { uniform: "modeUniform", axes: "modeAxes" };
const MODE_TIP_KEY: Readonly<Record<ScaleMode, "modeUniformTip" | "modeAxesTip">> = { uniform: "modeUniformTip", axes: "modeAxesTip" };
const NAME_KEY: Readonly<Record<FieldKey, "factor" | "factorX" | "factorY" | "factorZ">> = { factor: "factor", x: "factorX", y: "factorY", z: "factorZ" };
const TIP_KEY: Readonly<Record<FieldKey, "factorTip" | "factorXTip" | "factorYTip" | "factorZTip">> = { factor: "factorTip", x: "factorXTip", y: "factorYTip", z: "factorZTip" };

export function ScalePanel({ command, state, doc }: ScalePanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const axes = state.scaleMode === "axes";
  const keys: readonly FieldKey[] = axes ? SCALE_AXES : ["factor"];
  const nameOf = (key: FieldKey) => t(`steps.scale.${NAME_KEY[key]}`);
  const errorOf = (key: FieldKey) => state.errors.find((e) => e.key === key);

  // The words of a factor that does not read, once the user has used the form (the first of the fields in use).
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (!first) return null;
    const name = nameOf(first.key);
    if (first.kind === "tooSmall") return t("steps.scale.errorTooSmall", { name, min: minFactorText(comma) });
    if (first.parse.error === "notPositive" || first.parse.error === "zero") return t("steps.scale.errorPositive", { name });
    return fieldErrorText(t, first.parse, "factor", comma);
  })();
  const why = invalidWords(t, state.invalid);
  // Nothing chosen yet is what the pick field says; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noBody" ? null : why;

  const problem = failedProblem(failure);
  // A failed step the chosen bodies stand on (upstream_failed names it), or a step that ended one of them (body_ended), is a lost body; a problem of
  // the reference point is the point's. When a step ended the body the sentence names it and that step.
  const ended = endedBodyWords(t, doc, problem);
  const bodiesLost = namesObjectSteps(problem, state.bodies, doc);
  const pointProblem = bodiesLost ? null : namesReferenceSteps(problem, [state.point], doc) ? "lost" : referenceProblemOf(problem);
  const pointLost = pointProblem === "lost" || pointProblem === "ambiguous";
  // A point that is there but cannot be the centre of a scaling is said once, in the message line; its field stays as it is.
  const pointMisfit = pointProblem === "unsuitable" ? t("steps.scale.pointUnsuitable") : null;
  const message: DialogMessage = {
    // Lost references are said once, at their field.
    text: errorText ?? quietWhy ?? pointMisfit ?? t(axes ? "steps.scale.hintAxes" : "steps.scale.hint"),
    problem: errorText !== null || quietWhy !== null || pointMisfit !== null,
  };

  const words = stepGeomWords(t, doc);
  const isOrigin = state.point.kind === "originPoint";
  const bodyTexts = state.bodies.map((id) => bodyNameOf(t, doc, id));

  const numberField = (key: FieldKey): FieldSpec => {
    const name = nameOf(key);
    const shown = key === "factor" ? !axes : axes;
    return {
      type: "number",
      id: key === "factor" ? "factor" : `factor-${key}`,
      label: name,
      value: state.form.texts[key],
      onChange: (text: string) => command.setText(key, text),
      unit: "",
      ariaLabel: name,
      invalid: state.touched && errorOf(key) !== undefined,
      names: { sign: "positive", settings: doc.settings, decimalComma: comma, scope: documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, fieldPath(key))) },
      // The first row of the mode in use takes the keyboard; the rows of the other mode are not drawn at all (a deliberate switch of the layout).
      hidden: !shown,
      collapse: true,
      primary: key === keys[0],
      tip: t(`steps.scale.${TIP_KEY[key]}`),
      testId: key === "factor" ? "scale-factor" : `scale-factor-${key}`,
      decimal: comma ? ("comma" as const) : ("point" as const),
    };
  };

  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "bodies",
      label: t("steps.scale.bodies"),
      kind: "body",
      multiple: true,
      chosen: bodyTexts,
      emptyText: t("steps.scale.bodiesNone"),
      tip: t("steps.scale.bodiesTip"),
      testId: "scale-bodies",
      ...(state.bodies.length > 0 ? { onClear: () => command.setBodies([]) } : {}),
      ...(bodiesLost ? { lost: { onRepick: () => command.setBodies([]), text: ended ?? t("steps.scale.bodiesLost"), kind: "lost" as const } } : {}),
    },
    geomPickField({
      id: "point",
      label: t("steps.scale.point"),
      want: "point",
      chosen: chosenTexts([state.point], words),
      emptyText: t("steps.scale.pointNone"),
      tip: t("steps.scale.pointTip"),
      testId: "scale-point",
      // "Leeren" puts the point back to the origin; the origin itself has nothing to clear.
      ...(isOrigin ? {} : { onClear: () => command.setPoint(null) }),
      ...(pointLost ? { lost: { onRepick: () => command.setPoint(null), text: ended ?? t(pointProblem === "ambiguous" ? "steps.scale.pointAmbiguous" : "steps.scale.pointLost"), kind: pointProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const) } } : {}),
    }),
    {
      type: "choice",
      id: "mode",
      label: t("steps.scale.mode"),
      ariaLabel: t("steps.scale.mode"),
      value: state.scaleMode,
      onChange: (value: string) => command.setScaleMode(value as ScaleMode),
      options: SCALE_MODES.map((mode) => ({ value: mode, label: t(`steps.scale.${MODE_KEY[mode]}`), tip: t(`steps.scale.${MODE_TIP_KEY[mode]}`), testId: `scale-mode-${mode}` })),
    },
    numberField("factor"),
    ...SCALE_AXES.map((axis) => numberField(axis)),
  ];

  const canConfirm = state.bodies.length > 0 && state.errors.length === 0 && state.invalid === null && !state.confirming;
  const focusKey = `${state.scaleMode}|${state.bodies.join("+")}`;

  return (
    <FeatureDialogPanel id="scale" failure={notice} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="scale"
        title={t("steps.scale.title")}
        glyph={SCALE_GLYPH}
        ariaLabel={t("steps.scale.dialogLabel")}
        closeLabel={t("steps.scale.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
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
