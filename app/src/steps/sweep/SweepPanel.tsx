// The dialog of the sweep step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The
// areas and the path are chosen with clicks in the view (the path in the order of the clicks), then how the profile follows the path (turning
// with it or keeping its direction), the twist and the scale along it, and the result ("new body", "join", "cut", "intersect") with the bodies
// it works on. Every row has its room from the start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { fieldErrorText } from "../../model/index.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FeatureOperation, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import { chainTexts } from "../common/chain-pick.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { bodiesOfRefs, failedProblem, referenceProblemOf, unsuitableWords } from "../common/reference-problem.ts";
import type { SweepCommand, SweepState } from "./sweep-command.ts";
import type { SweepOrientation } from "./sweep-feature.ts";
import type { SweepFieldKey } from "./sweep-form.ts";
import { failureText, messageReserve, invalidWords } from "./sweep-messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { useNewComponent } from "../common/use-new-component.ts";

export interface SweepPanelProps {
  command: SweepCommand;
  state: SweepState;
  doc: HalfCubeDocument;
  /** The text of each chosen area ("Fläche 2 · Skizze1"), in the order of the choice. */
  profileTexts: readonly string[];
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];
const ORIENTATIONS: readonly SweepOrientation[] = ["frenet", "fixed"];
const ORIENTATION_KEY: Readonly<Record<SweepOrientation, "orientationFrenet" | "orientationFixed">> = { frenet: "orientationFrenet", fixed: "orientationFixed" };

export function SweepPanel({ command, state, doc, profileTexts }: SweepPanelProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.operation === "newBody" });
  const comma = usesDecimalComma(language);
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const orientation = state.orientation;
  const scopeOf = (field: SweepFieldKey) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, [field]));
  const errorOf = (key: SweepFieldKey) => state.errors.find((e) => e.key === key);
  const nameOf = (key: SweepFieldKey): string => t(key === "twist" ? "steps.sweep.twist" : "steps.sweep.scale");

  // The words of a field that does not read, once the user has used the form.
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (!first) return null;
    const p = first.parse;
    if (p.error === "zero") return t("steps.sweep.errorZero", { name: nameOf(first.key) });
    if (p.error === "notPositive") return t("steps.sweep.errorPositive", { name: nameOf(first.key) });
    return fieldErrorText(t, p, first.key === "twist" ? "angle" : "factor", comma);
  })();
  const why = invalidWords(t, state.invalid, doc);
  const failed = failedProblem(failure);
  const profileLost = failed?.code === "profile_not_found";
  // The areas are regions of sketches (profile_not_found), so a reference problem of a sweep is one of its path.
  // A step that ended the body of an edge of the path (body_ended) takes the path with it; the sentence names the body and that step.
  const ended = endedBodyWords(t, doc, failed);
  const pathProblem = referenceProblemOf(failed, undefined, bodiesOfRefs(state.path));
  const pathLost = pathProblem === "lost" || pathProblem === "ambiguous";
  // A path that is there but makes no chain the profile can follow is said once, in the message line; its field stays as it is.
  const pathMisfit = pathProblem === "unsuitable" ? unsuitableWords(t, failed, t("steps.sweep.pathUnsuitable")) : null;
  // Nothing chosen yet is what the pick fields say; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noProfile" || state.invalid?.kind === "noPath" ? null : why;
  const hint = orientation === "fixed" ? t("steps.sweep.hintFixed") : t("steps.sweep.hint");
  const message: DialogMessage = {
    // A lost reference is said once, at its field.
    text: errorText ?? quietWhy ?? pathMisfit ?? hint,
    problem: errorText !== null || quietWhy !== null || pathMisfit !== null,
  };

  const numberField = (key: SweepFieldKey, type: "angle" | "number", primary: boolean): FieldSpec => {
    const label = nameOf(key);
    return {
      type,
      id: key,
      label,
      value: state.form.texts[key],
      onChange: (text) => command.setText(key, text),
      unit: type === "angle" ? "°" : "",
      ariaLabel: type === "angle" ? t("steps.sweep.twistLabel", { name: label }) : label,
      invalid: state.touched && errorOf(key) !== undefined,
      names: { sign: key === "scale" ? "positive" : "any", settings: doc.settings, decimalComma: comma, scope: scopeOf(key) },
      // A fixed orientation has no twist (a deliberate switch of the orientation, so the row takes no room).
      hidden: key === "twist" && orientation === "fixed",
      collapse: true,
      primary,
      tip: t(key === "twist" ? "steps.sweep.twistTip" : "steps.sweep.scaleTip"),
      testId: `sweep-${key}`,
      decimal: comma ? ("comma" as const) : ("point" as const),
    };
  };

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const targetOperation = state.operation === "newBody" ? "join" : state.operation;
  const words = stepGeomWords(t, doc);

  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "profiles",
      label: t("steps.sweep.profiles"),
      kind: "profile",
      multiple: true,
      chosen: profileTexts,
      emptyText: t("steps.sweep.profilesNone"),
      tip: t("steps.sweep.profilesTip"),
      testId: "sweep-profiles",
      ...(state.profiles.length > 0 ? { onClear: () => command.clearProfiles() } : {}),
      ...(profileLost ? { lost: { onRepick: () => command.clearProfiles(), text: t("steps.sweep.profileLost"), kind: "lost" as const } } : {}),
    },
    geomPickField({
      id: "path",
      label: t("steps.sweep.path"),
      want: "curve",
      multiple: true,
      chosen: chainTexts(state.path, words),
      emptyText: t("steps.sweep.pathNone"),
      tip: t("steps.sweep.pathTip"),
      testId: "sweep-path",
      ...(state.path.length > 0 ? { onClear: () => command.clearPath() } : {}),
      ...(pathLost
        ? { lost: { onRepick: () => command.clearPath(), text: pathProblem === "ambiguous" ? t("steps.sweep.pathAmbiguous") : (ended ?? t("steps.sweep.pathLost")), kind: pathProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const) } }
        : {}),
    }),
    {
      type: "choice",
      id: "orientation",
      label: t("steps.sweep.orientation"),
      ariaLabel: t("steps.sweep.orientation"),
      value: orientation,
      onChange: (value) => command.setOrientation(value as SweepOrientation),
      options: ORIENTATIONS.map((o) => ({ value: o, label: t(`steps.sweep.${ORIENTATION_KEY[o]}`), testId: `sweep-orientation-${o}` })),
    },
    numberField("twist", "angle", true),
    numberField("scale", "number", false),
    {
      type: "operation",
      id: "operation",
      value: state.operation,
      onChange: (operation) => command.setOperation(operation, offered),
      available: OPERATIONS,
      tips: { newBody: t("steps.sweep.newBodyTip"), join: t("steps.sweep.joinTip"), cut: t("steps.sweep.cutTip"), intersect: t("steps.sweep.intersectTip") },
      testIdPrefix: "sweep",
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
      empty: { text: t("featureDialog.targets.none"), testId: "sweep-no-target" },
      testIdPrefix: "sweep-target",
    },
  ];

  const canConfirm = state.profiles.length > 0 && state.path.length > 0 && state.errors.length === 0 && state.invalid === null && !state.confirming;
  const focusKey = `${state.profiles.map((p) => p.region).join("+")}|${state.path.length}`;

  return (
    <FeatureDialogPanel id="sweep" failure={notice} failureReserve={failureReserve(t, "sweep")}>
      <FeatureDialog
        id="sweep"
        title={t("steps.sweep.title")}
        glyph="fnSweep"
        ariaLabel={t("steps.sweep.dialogLabel")}
        closeLabel={t("steps.sweep.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
        messageAfter="scale"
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
