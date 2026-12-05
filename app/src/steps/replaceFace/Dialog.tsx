// The dialog of the replace face step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. Two
// things are chosen with clicks in the view: the faces to replace and the target that replaces them; each row is a button that makes it the one the
// next click is for. There is no number to type. Every row has its room from the start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { chosenTexts, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { bodyNameOf, stepGeomWords } from "../common/geom-words.ts";
import { failedProblem, namesObjectSteps, namesReferenceSteps, referenceProblemOf, type ReferenceProblem } from "../common/reference-problem.ts";
import type { ReplaceFaceCommand, ReplaceFaceState } from "./command.ts";
import { failureReserve, failureText, invalidWords, messageReserve } from "./messages.ts";
import { REPLACE_FACE_GLYPH } from "./spec.ts";

export interface ReplaceFacePanelProps {
  command: ReplaceFaceCommand;
  state: ReplaceFaceState;
  doc: HalfCubeDocument;
}

/** Which of the two references a problem of the engine is about: the stored reference names its field ("faces[0]", "target"). */
const FIELD_OF = (field: string): "faces" | "target" | null => (field.startsWith("faces") ? "faces" : field.startsWith("target") ? "target" : null);

export function ReplaceFacePanel({ command, state, doc }: ReplaceFacePanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const title = t("steps.replaceFace.title");

  const why = invalidWords(t, state.invalid);
  // Nothing chosen yet is what the pick fields say; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noFaces" || state.invalid?.kind === "noTarget" ? null : why;

  // What a failed step says about the references: which field it names, and whether it is lost, ambiguous or just does not fit.
  const problem = failedProblem(failure);
  const kind: ReferenceProblem | null = referenceProblemOf(problem);
  const named = FIELD_OF(problem?.reference?.field ?? "");
  const bodies = [...new Set(state.faces.map((f) => f.body))];
  // A failed earlier step the faces or the target stand on (upstream_failed names it) is a lost reference of that field.
  const upstream = { faces: namesObjectSteps(problem, bodies, doc), target: namesReferenceSteps(problem, [state.target], doc) };
  const stateOf = (field: "faces" | "target"): ReferenceProblem | null => (upstream[field] ? "lost" : named === field ? kind : null);
  const faces = stateOf("faces");
  const target = stateOf("target");
  const gone = (p: ReferenceProblem | null) => p === "lost" || p === "ambiguous";
  // A step that ended the body a reference stands on (body_ended): the sentence names the body and that step, for whichever field it is lost.
  const ended = endedBodyWords(t, doc, problem);
  // A reference that is there but does not fit is said once, in the message line; its field stays as it is.
  const misfit = faces === "unsuitable" ? t("steps.replaceFace.facesUnsuitable") : target === "unsuitable" ? t("steps.replaceFace.targetUnsuitable") : null;
  const message: DialogMessage = {
    // Lost references are said once, at their field.
    text: quietWhy ?? misfit ?? t("steps.replaceFace.hint"),
    problem: quietWhy !== null || misfit !== null,
  };

  const words = stepGeomWords(t, doc);
  const lost = (p: ReferenceProblem | null, onRepick: () => void, lostKey: "facesLost" | "targetLost", ambiguousKey: "facesAmbiguous" | "targetAmbiguous") =>
    gone(p) ? { lost: { onRepick, kind: p === "ambiguous" ? ("ambiguous" as const) : ("lost" as const), text: p === "ambiguous" ? t(`steps.replaceFace.${ambiguousKey}`) : (ended ?? t(`steps.replaceFace.${lostKey}`)) } } : {};

  const fields: FieldSpec[] = [
    {
      ...geomPickField({
        id: "faces",
        label: t("steps.replaceFace.faces"),
        want: "face",
        multiple: true,
        chosen: state.faces.map((f) => t("steps.replaceFace.faceChosen", { body: bodyNameOf(t, doc, f.body) })),
        emptyText: t("steps.replaceFace.facesNone"),
        tip: t("steps.replaceFace.facesTip"),
        testId: "replace-face-faces",
        ...(state.faces.length > 0 ? { onClear: () => command.setFaces([]) } : {}),
        ...lost(faces, () => command.setFaces([]), "facesLost", "facesAmbiguous"),
      }),
      active: state.aim === "faces",
      onActivate: () => command.setAim("faces"),
    },
    {
      ...geomPickField({
        id: "target",
        label: t("steps.replaceFace.target"),
        want: "plane",
        // A face of any surface, an origin plane or a construction plane.
        accepts: ["plane", "face"],
        chosen: chosenTexts([state.target ?? undefined], words),
        emptyText: t("steps.replaceFace.targetNone"),
        tip: t("steps.replaceFace.targetTip"),
        testId: "replace-face-target",
        ...(state.target ? { onClear: () => command.setTarget(null) } : {}),
        ...lost(target, () => command.setTarget(null), "targetLost", "targetAmbiguous"),
      }),
      active: state.aim === "target",
      onActivate: () => command.setAim("target"),
    },
  ];

  const canConfirm = state.faces.length > 0 && state.target !== null && state.invalid === null && !state.confirming;
  const focusKey = `${state.faces.map((f) => `${f.body}:${f.face}`).join("|")}#${state.target ? JSON.stringify(state.target) : ""}`;

  return (
    <FeatureDialogPanel id="replace-face" failure={notice} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="replace-face"
        title={title}
        glyph={REPLACE_FACE_GLYPH}
        ariaLabel={title}
        closeLabel={t("steps.replaceFace.close", { title })}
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
