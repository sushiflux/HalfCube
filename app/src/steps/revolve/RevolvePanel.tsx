// The dialog of the revolve step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The
// areas and the axis are chosen with clicks in the view, the origin axes with a choice under the axis; then the kind of turn (an angle, a full
// turn, symmetric, two sides) with its angle fields, and the result ("new body", "join", "cut", "intersect") with the bodies it works on.
// Every row has its room from the start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { GeomRef, HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { quantityErrorText } from "../../model/index.ts";
import { chosenTexts, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FeatureOperation, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import type { RevolveCommand, RevolveState } from "./revolve-command.ts";
import type { RevolveExtent } from "./revolve-feature.ts";
import type { AngleKey } from "./revolve-form.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { bodiesOfRefs, failedProblem, unsuitableWords } from "../common/reference-problem.ts";
import { axisProblemOf, failureText, messageReserve, invalidWords } from "./revolve-messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { useNewComponent } from "../common/use-new-component.ts";

export interface RevolvePanelProps {
  command: RevolveCommand;
  state: RevolveState;
  doc: HalfCubeDocument;
  /** The text of each chosen area ("Fläche 2 · Skizze1"), in the order of the choice. */
  profileTexts: readonly string[];
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];
const EXTENTS: readonly RevolveExtent[] = ["angle", "full", "symmetric", "twoSides"];
const EXTENT_KEY: Readonly<Record<RevolveExtent, "extentAngle" | "extentFull" | "extentSymmetric" | "extentTwoSides">> = {
  angle: "extentAngle",
  full: "extentFull",
  symmetric: "extentSymmetric",
  twoSides: "extentTwoSides",
};

export function RevolvePanel({ command, state, doc, profileTexts }: RevolvePanelProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.operation === "newBody" });
  const comma = usesDecimalComma(language);
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const extent = state.form.extent;
  const scopeOf = (field: AngleKey) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, [field]));
  const errorOf = (key: AngleKey) => state.errors.find((e) => e.key === key);
  const nameOf = (key: AngleKey): string => (key === "angle2" ? t("steps.revolve.angle2") : extent === "symmetric" ? t("steps.revolve.angleTotal") : t("steps.revolve.angle"));

  // The words of a field that does not read, once the user has used the form.
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (!first) return null;
    if (first.sum) return t("steps.revolve.errorSum");
    const p = first.parse;
    if (!p) return null;
    if (p.error === "zero") return t("steps.revolve.errorZero", { name: nameOf(first.key) });
    if (p.error === "notPositive") return t("steps.revolve.errorPositive", { name: nameOf(first.key) });
    return quantityErrorText(t, p, "angle", comma);
  })();
  const why = invalidWords(t, state.invalid, doc);
  const code = failure?.kind === "preview" || failure?.kind === "rejected" ? failure.problem.code : null;
  const profileLost = code === "profile_not_found";
  // A step that ended the body of an edge chosen as the axis (body_ended) takes the axis with it; the sentence names the body and that step.
  const ended = endedBodyWords(t, doc, failedProblem(failure));
  const axisProblem = axisProblemOf(failure, state.profiles, bodiesOfRefs([state.axis]));
  // A reference that is gone is said once, at its field; an axis that is there but does not fit is said once, in the message line.
  const axisLost = axisProblem === "lost" || axisProblem === "ambiguous";
  // An axis turned out of the plane says how far (the reason the engine names); without it, the dialog's own general words.
  const axisMisfit =
    axisProblem === "notInPlane"
      ? unsuitableWords(t, failedProblem(failure), t("steps.revolve.axisNotInPlane"), { settings: doc.settings, decimalComma: comma })
      : axisProblem === "unsuitable"
        ? t("steps.revolve.axisUnsuitable")
        : null;
  // Nothing chosen yet is what the pick fields say; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noProfile" || state.invalid?.kind === "noAxis" ? null : why;
  const hint = extent === "full" ? t("steps.revolve.hintFull") : extent === "symmetric" ? t("steps.revolve.hintSymmetric") : extent === "twoSides" ? t("steps.revolve.hintTwoSides") : t("steps.revolve.hint");
  const message: DialogMessage = {
    text: errorText ?? quietWhy ?? axisMisfit ?? hint,
    problem: errorText !== null || quietWhy !== null || axisMisfit !== null,
  };

  const angleField = (key: AngleKey, primary: boolean): FieldSpec => {
    const error = errorOf(key);
    const label = nameOf(key);
    return {
      type: "angle",
      id: key,
      label,
      value: state.form.texts[key] ?? "",
      onChange: (text) => command.setText(key, text),
      unit: "°",
      ariaLabel: t("steps.revolve.angleLabel", { name: label }),
      invalid: state.touched && error !== undefined,
      names: { sign: key === "angle2" || extent === "symmetric" ? "positive" : "nonZero", settings: doc.settings, decimalComma: comma, scope: scopeOf(key) },
      // The angles belong to the extent: a full turn has none, the second angle only exists for two sides (a deliberate switch, no room kept).
      hidden: extent === "full" || (key === "angle2" && extent !== "twoSides"),
      collapse: true,
      primary,
      testId: `revolve-${key}`,
      decimal: comma ? ("comma" as const) : ("point" as const),
    };
  };

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const targetOperation = state.operation === "newBody" ? "join" : state.operation;
  const words = stepGeomWords(t, doc);
  const axis: GeomRef | null = state.axis;

  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "profiles",
      label: t("steps.revolve.profiles"),
      kind: "profile",
      multiple: true,
      chosen: profileTexts,
      emptyText: t("steps.revolve.profilesNone"),
      tip: t("steps.revolve.profilesTip"),
      testId: "revolve-profiles",
      ...(state.profiles.length > 0 ? { onClear: () => command.clearProfiles() } : {}),
      ...(profileLost ? { lost: { onRepick: () => command.clearProfiles(), text: t("steps.revolve.profileLost"), kind: "lost" as const } } : {}),
    },
    geomPickField({
      id: "axis",
      label: t("steps.revolve.axis"),
      want: "axis",
      chosen: chosenTexts([axis ?? undefined], words),
      emptyText: t("steps.revolve.axisNone"),
      tip: t("steps.revolve.axisTip"),
      testId: "revolve-axis",
      ...(axis ? { onClear: () => command.setAxis(null) } : {}),
      ...(axisLost ? { lost: { onRepick: () => command.setAxis(null), text: axisProblem === "ambiguous" ? t("steps.revolve.axisAmbiguous") : (ended ?? t("steps.revolve.axisLost")), kind: axisProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const) } } : {}),
    }),
    {
      type: "choice",
      id: "extent",
      label: t("steps.revolve.extent"),
      ariaLabel: t("steps.revolve.extent"),
      value: extent,
      onChange: (value) => command.setExtent(value as RevolveExtent),
      options: EXTENTS.map((e) => ({ value: e, label: t(`steps.revolve.${EXTENT_KEY[e]}`), testId: `revolve-extent-${e}` })),
    },
    angleField("angle", true),
    angleField("angle2", false),
    {
      type: "operation",
      id: "operation",
      value: state.operation,
      onChange: (operation) => command.setOperation(operation, offered),
      available: OPERATIONS,
      tips: { newBody: t("steps.revolve.newBodyTip"), join: t("steps.revolve.joinTip"), cut: t("steps.revolve.cutTip"), intersect: t("steps.revolve.intersectTip") },
      testIdPrefix: "revolve",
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
      empty: { text: t("featureDialog.targets.none"), testId: "revolve-no-target" },
      testIdPrefix: "revolve-target",
    },
  ];

  const canConfirm = state.profiles.length > 0 && state.axis !== null && state.errors.length === 0 && state.invalid === null && !state.confirming;
  const focusKey = `${state.profiles.map((p) => p.region).join("+")}|${state.axis ? JSON.stringify(state.axis) : ""}`;

  return (
    <FeatureDialogPanel id="revolve" failure={notice} failureReserve={failureReserve(t, "revolve")}>
      <FeatureDialog
        id="revolve"
        title={t("steps.revolve.title")}
        glyph="fnRevolve"
        ariaLabel={t("steps.revolve.dialogLabel")}
        closeLabel={t("steps.revolve.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
        messageAfter="angle2"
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
