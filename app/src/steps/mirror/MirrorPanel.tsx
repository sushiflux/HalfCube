// The dialog of the mirror step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it.
// What is mirrored (bodies or what steps made) and the objects, chosen with clicks in the view; the mirror plane (an origin plane, a construction
// plane or a flat face); and the result ("new body", "join", "cut", "intersect") with the bodies it works on. Every row has its room from the
// start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { geomRefBodies } from "../../document/kinds/geom-ref.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { chosenTexts, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FeatureOperation, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import type { MirrorCommand, MirrorState } from "./mirror-command.ts";
import type { MirrorSource } from "./mirror-feature.ts";
import { failureText, messageReserve, invalidWords, isNotChosenYet } from "./mirror-messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { failedProblem, namesObjectSteps, referenceProblemOf } from "../common/reference-problem.ts";
import { useNewComponent } from "../common/use-new-component.ts";

export interface MirrorPanelProps {
  command: MirrorCommand;
  state: MirrorState;
  doc: HalfCubeDocument;
  /** The names of the chosen objects (bodies, or steps), in the order of the choice. */
  objectTexts: readonly string[];
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];
const SOURCES: readonly MirrorSource[] = ["bodies", "steps"];
const SOURCE_KEY = { bodies: "sourceBodies", steps: "sourceSteps" } as const satisfies Readonly<Record<MirrorSource, string>>;

export function MirrorPanel({ command, state, doc, objectTexts }: MirrorPanelProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.operation === "newBody" });
  const comma = usesDecimalComma(language);
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);

  const why = invalidWords(t, state.invalid, doc);
  const quietWhy = isNotChosenYet(state.invalid) ? null : why;
  const problem = failedProblem(failure);
  const code = problem?.code ?? null;
  const refs = problem?.refs ?? [];
  // A problem of the objects is told apart from one of the plane by what it names. A failed step (upstream_failed) is a chosen step or the
  // step that makes a chosen body: the engine names that step, not the body. A step without a body of its own (reference_unsuitable) is
  // named by its id. A problem of a stored face or edge names its body too, and that body may well be a mirrored object (a body mirrored on
  // its own face), so it carries the reference it is about and is never one of the objects.
  // A step that ended a body (body_ended) is told by the body it names: a mirrored object, or the body of the plane's face.
  const ended = endedBodyWords(t, doc, problem);
  const objectsLost = namesObjectSteps(problem, state.objects, doc);
  const objectsMisfit =
    code === "reference_unsuitable" && problem?.reference === undefined && state.objects.some((o) => refs.includes(o)) ? t("steps.mirror.objectsUnsuitable") : null;
  const aboutObjects = objectsLost || objectsMisfit !== null;
  // The plane: gone (its step failed, or the face is lost or cut into pieces), or there but no plane for a mirror (a face that is not flat).
  const planeProblem = aboutObjects ? null : code === "upstream_failed" ? "lost" : referenceProblemOf(problem, ["reference_unsuitable", "face_not_planar"], state.plane ? geomRefBodies(state.plane) : []);
  const planeLost = planeProblem === "lost" || planeProblem === "ambiguous";
  const planeLostText = planeProblem === "ambiguous" ? t("steps.mirror.planeAmbiguous") : (ended ?? t("steps.mirror.planeLost"));
  const planeMisfit = planeProblem !== "unsuitable" ? null : t(code === "face_not_planar" ? "steps.mirror.planeNotPlanar" : "steps.mirror.planeUnsuitable");
  const misfit = objectsMisfit ?? planeMisfit;
  const message: DialogMessage = {
    // A lost reference is said once, at its field; only a lost plane without a chosen one (no field to show it) is said here. One that is
    // there but does not fit is said here, once, and its field stays as it is.
    text: quietWhy ?? misfit ?? (planeLost && !state.plane ? planeLostText : t("steps.mirror.hint")),
    problem: quietWhy !== null || misfit !== null || (planeLost && !state.plane),
  };

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const targetOperation = state.operation === "newBody" ? "join" : state.operation;
  const words = stepGeomWords(t, doc);
  const fromSteps = state.source === "steps";

  const fields: FieldSpec[] = [
    {
      type: "choice",
      id: "source",
      label: t("steps.mirror.source"),
      ariaLabel: t("steps.mirror.source"),
      value: state.source,
      onChange: (value) => command.setSource(value as MirrorSource),
      options: SOURCES.map((s) => ({ value: s, label: t(`steps.mirror.${SOURCE_KEY[s]}`), testId: `mirror-source-${s}` })),
    },
    {
      type: "pick",
      id: "objects",
      label: t("steps.mirror.objects"),
      kind: fromSteps ? "face" : "body",
      multiple: true,
      chosen: objectTexts,
      emptyText: t(fromSteps ? "steps.mirror.objectsNoneSteps" : "steps.mirror.objectsNoneBodies"),
      tip: `${t(fromSteps ? "steps.mirror.objectsTipSteps" : "steps.mirror.objectsTipBodies")} ${t("steps.mirror.sourceTip")}`,
      testId: "mirror-objects",
      ...(state.objects.length > 0 ? { onClear: () => command.clearObjects() } : {}),
      ...(objectsLost ? { lost: { onRepick: () => command.clearObjects(), text: ended ?? t("steps.mirror.objectsLost"), kind: "lost" as const } } : {}),
    },
    geomPickField({
      id: "plane",
      label: t("steps.mirror.plane"),
      want: "plane",
      chosen: chosenTexts([state.plane ?? undefined], words),
      emptyText: t("steps.mirror.planeNone"),
      tip: t("steps.mirror.planeTip"),
      testId: "mirror-plane",
      ...(state.plane ? { onClear: () => command.setPlane(null) } : {}),
      ...(planeLost && state.plane ? { lost: { onRepick: () => command.setPlane(null), text: planeLostText, kind: planeProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const) } } : {}),
    }),
    {
      type: "operation",
      id: "operation",
      value: state.operation,
      onChange: (operation) => command.setOperation(operation, offered),
      available: OPERATIONS,
      tips: { newBody: t("steps.mirror.newBodyTip"), join: t("steps.mirror.joinTip"), cut: t("steps.mirror.cutTip"), intersect: t("steps.mirror.intersectTip") },
      testIdPrefix: "mirror",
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
      empty: { text: t("featureDialog.targets.none"), testId: "mirror-no-target" },
      testIdPrefix: "mirror-target",
    },
  ];

  const canConfirm = state.invalid === null && !state.confirming;
  const focusKey = `${state.source}|${state.objects.join("+")}`;

  return (
    <FeatureDialogPanel id="mirror" failure={notice} failureReserve={failureReserve(t, "mirror")}>
      <FeatureDialog
        id="mirror"
        title={t("steps.mirror.title")}
        glyph="fnMirror"
        ariaLabel={t("steps.mirror.dialogLabel")}
        closeLabel={t("steps.mirror.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t)}
        messageAfter="plane"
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
