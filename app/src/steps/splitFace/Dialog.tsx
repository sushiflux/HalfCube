// The dialog of the split face step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The
// faces and the tool are chosen with clicks in the view (the row that is lit takes the next click, or the user aims it by clicking a row); the choice
// "Werkzeug ist" switches between a plane or face and sketch curves, and curves are projected at right angles or along a direction. Every row has its
// room from the start, so nothing moves when a hint, a problem or a preview appears; only the switch to curves changes the rows on purpose (the rows
// of the projection come and go).
import { useMemo } from "react";
import type { HalfCubeDocument, SplitFaceFeature } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { chosenTexts, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { bodyNameOf, stepGeomWords } from "../common/geom-words.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { failedProblem, namesObjectSteps, namesReferenceSteps } from "../common/reference-problem.ts";
import type { SplitCommand, SplitState } from "../split-common/command.ts";
import { failureReserve, failureText, invalidWords, lostField } from "../split-common/messages.ts";
import { toolRefs, toolTexts } from "../split-common/tools.ts";
import { toolOf } from "./feature.ts";
import { messageReserve } from "./messages.ts";
import { SPLIT_FACE_GLYPH, SPLIT_FACE_TOOL_KINDS, SPLIT_PROJECTIONS, type SplitFaceDraft, type SplitFaceTarget, type SplitFaceToolKind, type SplitProjection } from "./spec.ts";

export type SplitFaceCommand = SplitCommand<SplitFaceDraft, SplitFaceFeature, SplitFaceTarget>;
export type SplitFaceState = SplitState<SplitFaceDraft, SplitFaceTarget>;

export interface SplitFacePanelProps {
  command: SplitFaceCommand;
  state: SplitFaceState;
  doc: HalfCubeDocument;
}

const KIND_KEY: Readonly<Record<SplitFaceToolKind, "toolKindSurface" | "toolKindCurves">> = { surface: "toolKindSurface", curves: "toolKindCurves" };
const KIND_TIP_KEY: Readonly<Record<SplitFaceToolKind, "toolKindSurfaceTip" | "toolKindCurvesTip">> = { surface: "toolKindSurfaceTip", curves: "toolKindCurvesTip" };
const PROJECT_KEY: Readonly<Record<SplitProjection, "projectNormal" | "projectAlong">> = { normal: "projectNormal", along: "projectAlong" };
const PROJECT_TIP_KEY: Readonly<Record<SplitProjection, "projectNormalTip" | "projectAlongTip">> = { normal: "projectNormalTip", along: "projectAlongTip" };

export function SplitFacePanel({ command, state, doc }: SplitFacePanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, "splitFace", failure, doc, comma) : null), [t, failure, doc, comma]);
  const draft = state.draft;
  if (!draft) return null;
  const curves = draft.toolKind === "curves";
  const along = curves && draft.project === "along";
  const tool = toolOf(draft);

  // What a failed step says about the references: which field it names, and whether it is lost, ambiguous or just does not fit.
  const problem = failedProblem(failure);
  const named = lostField(problem, ["faces", "tool.direction", "tool"] as const);
  const gone = (field: "faces" | "tool.direction" | "tool") => (named?.field === field && (named.kind === "lost" || named.kind === "ambiguous") ? named.kind : null);
  // A step that ended the body of a reference (body_ended): the sentence names the body and that step, for whichever field it is lost.
  const ended = endedBodyWords(t, doc, problem);
  const facesUpstream = draft.faces.length > 0 && namesObjectSteps(problem, [draft.faces[0]!.body], doc);
  const toolUpstream = !facesUpstream && tool !== null && namesReferenceSteps(problem, toolRefs(tool), doc);
  const directionUpstream = !facesUpstream && !toolUpstream && along && namesReferenceSteps(problem, [draft.direction], doc);
  const facesGone = facesUpstream ? "lost" : gone("faces");
  const toolGone = toolUpstream ? "lost" : gone("tool");
  const directionGone = directionUpstream ? "lost" : gone("tool.direction");
  const misfit = named?.kind === "unsuitable" && named.field !== "faces" ? t("steps.splitFace.splitToolUnsuitable") : null;

  const why = invalidWords(t, "splitFace", state.invalid, doc);
  const ready = state.invalid === null;
  const message: DialogMessage = {
    // Lost references are said once, at their field.
    text: why ?? misfit ?? t(ready ? "steps.splitFace.hint" : "steps.splitFace.hintEmpty"),
    problem: why !== null || misfit !== null,
  };

  const words = stepGeomWords(t, doc);
  const clearTool = () => command.update(curves ? { curves: null } : { surface: null }, "tool");
  const fields: FieldSpec[] = [
    {
      ...geomPickField({
        id: "faces",
        label: t("steps.splitFace.faces"),
        want: "face",
        multiple: true,
        chosen: draft.faces.map((f) => t("steps.splitFace.faceChosen", { body: bodyNameOf(t, doc, f.body) })),
        emptyText: t("steps.splitFace.facesNone"),
        tip: t("steps.splitFace.facesTip"),
        testId: "splitFace-faces",
        ...(draft.faces.length > 0 ? { onClear: () => command.update({ faces: [] }, "faces") } : {}),
        ...(facesGone
          ? {
              lost: {
                onRepick: () => command.update({ faces: [] }, "faces"),
                kind: facesGone,
                text: ended ?? t(facesUpstream ? "steps.splitFace.facesUpstream" : facesGone === "ambiguous" ? "steps.splitFace.facesAmbiguous" : "steps.splitFace.facesLost"),
              },
            }
          : {}),
      }),
      active: state.active === "faces",
      onActivate: () => command.setActive("faces"),
    },
    {
      type: "choice",
      id: "toolKind",
      label: t("steps.splitFace.toolKind"),
      ariaLabel: t("steps.splitFace.toolKind"),
      value: draft.toolKind,
      onChange: (value: string) => command.update({ toolKind: value as SplitFaceToolKind }, "tool"),
      options: SPLIT_FACE_TOOL_KINDS.map((kind) => ({ value: kind, label: t(`steps.splitFace.${KIND_KEY[kind]}`), tip: t(`steps.splitFace.${KIND_TIP_KEY[kind]}`), testId: `splitFace-toolKind-${kind}` })),
    },
    {
      type: "pick",
      id: "tool",
      label: t("steps.splitFace.splitTool"),
      kind: curves ? "curve" : "plane",
      accepts: curves ? ["curve"] : ["plane", "face"],
      ...(curves ? { multiple: true } : {}),
      chosen: tool ? toolTexts(tool, words) : [],
      emptyText: t(curves ? "steps.splitFace.curvesNone" : "steps.splitFace.splitToolNone"),
      tip: t(curves ? "steps.splitFace.curvesTip" : "steps.splitFace.splitToolTip"),
      testId: "splitFace-tool",
      active: state.active === "tool",
      onActivate: () => command.setActive("tool"),
      ...(tool ? { onClear: clearTool } : {}),
      ...(toolGone ? { lost: { onRepick: clearTool, kind: toolGone, text: ended ?? t(toolGone === "ambiguous" ? "steps.splitFace.splitToolAmbiguous" : "steps.splitFace.splitToolLost") } } : {}),
    },
    {
      type: "choice",
      id: "project",
      label: t("steps.splitFace.project"),
      ariaLabel: t("steps.splitFace.project"),
      value: draft.project,
      onChange: (value: string) => command.update({ project: value as SplitProjection }, value === "along" && draft.direction === null ? "direction" : undefined),
      options: SPLIT_PROJECTIONS.map((p) => ({ value: p, label: t(`steps.splitFace.${PROJECT_KEY[p]}`), tip: t(`steps.splitFace.${PROJECT_TIP_KEY[p]}`), testId: `splitFace-project-${p}` })),
      // The projection belongs to curves only (a deliberate switch of the layout, so no room is kept).
      hidden: !curves,
      collapse: true,
    },
    {
      ...geomPickField({
        id: "direction",
        label: t("steps.splitFace.direction"),
        want: "axis",
        chosen: chosenTexts([draft.direction ?? undefined], words),
        emptyText: t("steps.splitFace.directionNone"),
        tip: t("steps.splitFace.directionTip"),
        testId: "splitFace-direction",
        hidden: !along,
        collapse: true,
        ...(draft.direction ? { onClear: () => command.update({ direction: null }, "direction") } : {}),
        ...(directionGone ? { lost: { onRepick: () => command.update({ direction: null }, "direction"), kind: directionGone, text: ended ?? t("steps.splitFace.directionLost") } } : {}),
      }),
      active: state.active === "direction",
      onActivate: () => command.setActive("direction"),
    },
  ];

  const canConfirm = state.invalid === null && !state.confirming;
  const focusKey = `${draft.faces.length}|${draft.toolKind}|${draft.project}`;

  return (
    <FeatureDialogPanel id="splitFace" failure={notice} failureReserve={failureReserve(t, "splitFace")}>
      <FeatureDialog
        id="splitFace"
        title={t("steps.splitFace.title")}
        glyph={SPLIT_FACE_GLYPH}
        ariaLabel={t("steps.splitFace.dialogLabel")}
        closeLabel={t("steps.splitFace.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t)}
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
