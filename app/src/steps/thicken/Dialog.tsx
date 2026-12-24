// The dialog of the thicken step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The faces
// are chosen with clicks in the view, then the thickness, the side (outside, inside, both), and the result ("new body", "join", "cut", "intersect")
// with the bodies it works on. Every row has its room from the start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { unitLabelOf } from "../../document/display.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { lengthUnitOf } from "../../document/units.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FeatureOperation, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import type { ThickenCommand, ThickenState } from "./command.ts";
import { failureText, messageReserve, invalidWords } from "./messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { failedProblem, referenceProblemOf } from "../common/reference-problem.ts";
import { useNewComponent } from "../common/use-new-component.ts";
import { THICKEN_GLYPH, THICKEN_SIDES, type ThickenSide } from "./spec.ts";

export interface ThickenPanelProps {
  command: ThickenCommand;
  state: ThickenState;
  doc: HalfCubeDocument;
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];
const SIDE_KEY: Readonly<Record<ThickenSide, "sideOutside" | "sideInside" | "sideBoth">> = { outside: "sideOutside", inside: "sideInside", both: "sideBoth" };
const SIDE_TIP_KEY: Readonly<Record<ThickenSide, "sideOutsideTip" | "sideInsideTip" | "sideBothTip">> = { outside: "sideOutsideTip", inside: "sideInsideTip", both: "sideBothTip" };

export function ThickenPanel({ command, state, doc }: ThickenPanelProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.operation === "newBody" });
  const comma = usesDecimalComma(language);
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const name = state.side === "both" ? t("steps.thicken.thicknessTotal") : t("steps.thicken.thickness");
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;

  // The words of a thickness that does not read, once the user has used the form.
  const errorText = (() => {
    const error = state.error;
    if (!state.touched || !error) return null;
    if (error.kind === "tooThin") return t("steps.thicken.errorTooThin", { name, min: comma ? "0,001 mm" : "0.001 mm" });
    if (error.parse.error === "notPositive" || error.parse.error === "zero") return t("steps.thicken.errorPositive", { name });
    return quantityErrorText(t, error.parse, "length", comma);
  })();
  const why = invalidWords(t, state.invalid, doc);
  const problem = failedProblem(failure);
  // A step that ended the body of the faces (body_ended) loses them; the sentence names the body and that step.
  const ended = endedBodyWords(t, doc, problem);
  const facesProblem = referenceProblemOf(problem, undefined, state.faces.map((f) => f.body));
  const facesLost = facesProblem === "lost" || facesProblem === "ambiguous";
  // Faces that are there but do not fit are said once, in the message line. The engine finds the faces as a set (features/thicken.cpp), so
  // today it answers only "lost"; an "unsuitable" of a later engine is still never called lost.
  const facesMisfit = facesProblem === "unsuitable" ? t("steps.thicken.facesUnsuitable") : null;
  // Nothing chosen yet is what the pick field says; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noFaces" ? null : why;
  const message: DialogMessage = {
    // Lost faces are said once, at their field.
    text: errorText ?? quietWhy ?? facesMisfit ?? t(`steps.thicken.${SIDE_TIP_KEY[state.side]}`),
    problem: errorText !== null || quietWhy !== null || facesMisfit !== null,
  };

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const targetOperation = state.operation === "newBody" ? "join" : state.operation;
  const scope = documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, ["thickness"]));

  const fields: FieldSpec[] = [
    geomPickField({
      id: "faces",
      label: t("steps.thicken.faces"),
      want: "face",
      multiple: true,
      chosen: state.faces.map((f) => t("steps.thicken.faceChosen", { body: bodyName(f.body) })),
      emptyText: t("steps.thicken.facesNone"),
      tip: t("steps.thicken.facesTip"),
      testId: "thicken-faces",
      onClear: () => command.setFaces([]),
      ...(facesLost
        ? { lost: { onRepick: () => command.setFaces([]), kind: facesProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const), text: facesProblem === "ambiguous" ? t("steps.thicken.facesAmbiguous") : (ended ?? t("steps.thicken.facesLost")) } }
        : {}),
    }),
    {
      type: "length",
      id: "thickness",
      label: name,
      value: state.form.text,
      onChange: (text: string) => command.setText(text),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.thicken.fieldLabel", { name, unit }),
      invalid: state.touched && state.error !== null,
      names: { sign: "positive", settings, decimalComma: comma, scope },
      primary: true,
      testId: "thicken-thickness",
      decimal: comma ? ("comma" as const) : ("point" as const),
    },
    {
      type: "choice",
      id: "side",
      label: t("steps.thicken.side"),
      ariaLabel: t("steps.thicken.side"),
      value: state.side,
      onChange: (value: string) => command.setSide(value as ThickenSide),
      options: THICKEN_SIDES.map((side) => ({ value: side, label: t(`steps.thicken.${SIDE_KEY[side]}`), testId: `thicken-side-${side}` })),
    },
    {
      type: "operation",
      id: "operation",
      value: state.operation,
      onChange: (operation) => command.setOperation(operation, offered),
      available: OPERATIONS,
      tips: { newBody: t("steps.thicken.newBodyTip"), join: t("steps.thicken.joinTip"), cut: t("steps.thicken.cutTip"), intersect: t("steps.thicken.intersectTip") },
      testIdPrefix: "thicken",
    },
    {
      type: "targets",
      id: "targets",
      label: t(targetOperation === "join" ? "featureDialog.targets.labelJoin" : "featureDialog.targets.labelMany"),
      hidden: state.operation === "newBody",
      operation: targetOperation,
      ariaLabel: t("featureDialog.targets.label"),
      options: offered.map((id) => ({ id, name: bodyName(id) })),
      chosen: state.targets,
      onChange: (ids) => command.setTargets(ids),
      empty: { text: t("featureDialog.targets.none"), testId: "thicken-no-target" },
      testIdPrefix: "thicken-target",
    },
  ];

  const canConfirm = state.faces.length > 0 && state.error === null && state.invalid === null && !state.confirming;
  const focusKey = state.faces.map((f) => `${f.body}:${f.face}`).join("|");

  return (
    <FeatureDialogPanel id="thicken" failure={notice} failureReserve={failureReserve(t, "thicken")}>
      <FeatureDialog
        id="thicken"
        title={t("steps.thicken.title")}
        glyph={THICKEN_GLYPH}
        ariaLabel={t("steps.thicken.dialogLabel")}
        closeLabel={t("steps.thicken.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
        messageAfter="side"
        newComponent={newComponent}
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
