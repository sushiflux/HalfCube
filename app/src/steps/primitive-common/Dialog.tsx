// The dialog of a primitive step (box, cylinder, sphere, torus): its fields as data for the shared frame (ui/feature-dialog), plus the notice
// for a failure laid under it. The plane (chosen with a click in the view), the centre in the plane's coordinates, the sizes of the kind, for
// the box the choice of one-sided or symmetric height, and the result ("new body", "join", "cut", "intersect") with the bodies it works on.
// Every row has its room from the start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { unitLabelOf } from "../../document/display.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { planeKey } from "../../document/index.ts";
import { lengthUnitOf } from "../../document/units.ts";
import type { HalfCubeDocument, PlaneRef } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { bodyNameOf, stepNameOf } from "../common/geom-words.ts";
import { quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec, type FeatureOperation } from "../../ui/feature-dialog/index.ts";
import type { PrimitiveCommand, PrimitiveState } from "./command.ts";
import type { FieldKey } from "./form.ts";
import { failureText, messageReserve, invalidWords } from "./messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { bodiesOfRefs, referenceProblemOf } from "../common/reference-problem.ts";
import { useNewComponent } from "../common/use-new-component.ts";
import { PRIMITIVES, type PrimitiveType, type SizeField } from "./spec.ts";

export interface PrimitivePanelProps {
  type: PrimitiveType;
  command: PrimitiveCommand;
  state: PrimitiveState;
  doc: HalfCubeDocument;
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];

/** What the plane field says for the stored plane: an origin plane by its name in the tree, a face by its body. */
function planeText(t: ReturnType<typeof useI18n>["t"], plane: PlaneRef, doc: HalfCubeDocument): string {
  if (plane.kind === "originPlane") return t(plane.plane === "xy" ? "main.tree.planeXy" : plane.plane === "xz" ? "main.tree.planeXz" : "main.tree.planeYz");
  if (plane.kind === "bodyFace") return t("steps.primitive.faceChosen", { body: bodyNameOf(t, doc, plane.face.body) });
  return stepNameOf(t, doc, plane.step);
}

export function PrimitivePanel({ type, command, state, doc }: PrimitivePanelProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.operation === "newBody" });
  const spec = PRIMITIVES[type];
  const comma = usesDecimalComma(language);
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const scopeOf = (field: SizeField) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, [field]));
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const errorOf = (key: FieldKey) => state.errors.find((e) => e.key === key);
  const nameOf = (key: FieldKey): string => (key === "centerX" ? t("steps.primitive.centerX") : key === "centerY" ? t("steps.primitive.centerY") : sizeName(key));
  const sizeName = (field: SizeField): string => (field === "height" && state.form.symmetric ? t("steps.primitive.thickness") : t(`steps.primitive.${field}`));

  // The words of a field that does not read, once the user has used the form.
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (first) {
      const p = first.parse;
      if (p.error === "zero") return t("steps.primitive.errorZero", { name: nameOf(first.key) });
      if (p.error === "notPositive") return t("steps.primitive.errorPositive", { name: nameOf(first.key) });
      return quantityErrorText(t, p, "length", comma);
    }
    return state.tubeTooWide ? t("steps.primitive.tubeTooWide") : null;
  })();
  const why = invalidWords(t, state.invalid, doc);
  // The plane: gone or cut into pieces (at its field), or a face that is there but not flat at this point of the timeline (said once in the
  // message line; its field stays as it is).
  const previewProblem = failure?.kind === "preview" ? failure.problem : null;
  // A step that ended the body of the plane's face (body_ended) takes the plane with it; the sentence names the body and that step.
  const ended = endedBodyWords(t, doc, previewProblem);
  const planeProblem = referenceProblemOf(previewProblem, ["face_not_planar"], bodiesOfRefs([state.plane]));
  const planeLost = planeProblem === "lost" || planeProblem === "ambiguous";
  const planeMisfit = planeProblem === "unsuitable" ? t("steps.primitive.planeNotPlanar") : null;
  // No plane yet is what the pick field says; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noPlane" ? null : why;
  const message: DialogMessage = {
    // A lost plane is said once, at its field.
    text: errorText ?? quietWhy ?? planeMisfit ?? (state.form.symmetric ? t("steps.primitive.hintSymmetric") : spec.sizes.some((s) => s.field === "height") ? t("steps.primitive.hintHeight") : t("steps.primitive.hint")),
    problem: errorText !== null || quietWhy !== null || planeMisfit !== null,
  };

  const numberField = (key: FieldKey, primary: boolean, size?: SizeField): FieldSpec => {
    const error = errorOf(key);
    const label = nameOf(key);
    return {
      type: "length",
      id: key,
      label,
      value: state.form.texts[key] ?? "",
      onChange: (text) => command.setText(key, text),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.primitive.fieldLabel", { name: label, unit }),
      invalid: state.touched && (error !== undefined || (key === "minorDiameter" && state.tubeTooWide)),
      // The sizes take formulas with the names of the document; the centre takes plain numbers.
      ...(size ? { names: { sign: spec.sizes.find((s) => s.field === size)?.sign ?? "positive", settings, decimalComma: comma, scope: scopeOf(size) } } : {}),
      primary,
      testId: `${type}-${key}`,
      decimal: comma ? ("comma" as const) : ("point" as const),
    };
  };

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const targetOperation = state.operation === "newBody" ? "join" : state.operation;

  const fields: FieldSpec[] = [
    geomPickField({
      id: "plane",
      label: t("steps.primitive.plane"),
      want: "plane",
      chosen: state.plane ? [planeText(t, state.plane, doc)] : [],
      emptyText: t("steps.primitive.planeNone"),
      tip: t("steps.primitive.planeTip"),
      testId: `${type}-plane`,
      ...(planeLost
        ? { lost: { onRepick: () => command.setPlane(null), text: planeProblem === "ambiguous" ? t("steps.primitive.planeAmbiguous") : (ended ?? t("steps.primitive.planeLost")), kind: planeProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const) } }
        : {}),
    }),
    numberField("centerX", false),
    numberField("centerY", false),
    // The sizes in their order; the choice of the height's side (one side or symmetric) stands right above the height it belongs to.
    ...spec.sizes.flatMap((size, i): FieldSpec[] => {
      const number = numberField(size.field, i === 0, size.field);
      if (!spec.symmetric || size.field !== "height") return [number];
      return [
        {
          type: "choice",
          id: "heightMode",
          label: t("steps.primitive.heightMode"),
          ariaLabel: t("steps.primitive.heightMode"),
          value: state.form.symmetric ? "symmetric" : "oneSide",
          onChange: (value: string) => command.setSymmetric(value === "symmetric"),
          options: [
            { value: "oneSide", label: t("steps.primitive.oneSide"), testId: `${type}-one-side` },
            { value: "symmetric", label: t("steps.primitive.symmetric"), testId: `${type}-symmetric` },
          ],
        },
        number,
      ];
    }),
    {
      type: "operation",
      id: "operation",
      value: state.operation,
      onChange: (operation) => command.setOperation(operation, offered),
      available: OPERATIONS,
      tips: { newBody: t("steps.primitive.newBodyTip"), join: t("steps.primitive.joinTip"), cut: t("steps.primitive.cutTip"), intersect: t("steps.primitive.intersectTip") },
      testIdPrefix: type,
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
      empty: { text: t("featureDialog.targets.none"), testId: `${type}-no-target` },
      testIdPrefix: `${type}-target`,
    },
  ];

  const canConfirm = state.plane !== null && state.errors.length === 0 && !state.tubeTooWide && state.invalid === null && !state.confirming;
  const focusKey = state.plane ? planeKey(state.plane) : "";

  return (
    <FeatureDialogPanel id={type} failure={notice} failureReserve={failureReserve(t, "primitive")}>
      <FeatureDialog
        id={type}
        title={t(`steps.${type}.title`)}
        glyph={spec.glyph}
        ariaLabel={t(`steps.${type}.dialogLabel`)}
        closeLabel={t(`steps.${type}.close`)}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, type, comma)}
        messageAfter={spec.sizes[spec.sizes.length - 1]?.field ?? "plane"}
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
