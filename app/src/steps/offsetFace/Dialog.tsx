// The dialog of the offset face step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The
// faces are chosen with clicks in the view, then the distance (positive out of the material, negative into it). Every row has its room from the
// start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { lengthUnitOf } from "../../document/units.ts";
import { limitProblem, limitReserve, limitRow, type FieldLimit } from "../common/max-value-texts.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { failedProblem, referenceProblemOf } from "../common/reference-problem.ts";
import type { OffsetFaceCommand, OffsetFaceState } from "./command.ts";
import { failureReserve, failureText, invalidWords, messageReserve } from "./messages.ts";
import { glyphOfTool } from "./spec.ts";

export interface OffsetFacePanelProps {
  command: OffsetFaceCommand;
  state: OffsetFaceState;
  doc: HalfCubeDocument;
  /** How far the distance can go out (max.) and in (min.) for the chosen faces (roadmap 3.4) and what the field reads to; absent: no limit row. */
  limit?: FieldLimit;
}

export function OffsetFacePanel({ command, state, doc, limit }: OffsetFacePanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const format = { kind: "length" as const, settings: doc.settings, decimalComma: comma };
  // A distance beyond what the faces allow: said while typing, OK waits. The kernel's failure of that preview stays under the dialog (no preview).
  const tooLarge = limit ? limitProblem(t, limit.value, limit.answers, format) : null;
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const name = t("steps.offsetFace.distance");
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  // A step written by "Drücken/Ziehen" keeps its name when it is edited here.
  const title = state.tool === "pressPull" ? t("steps.offsetFace.titlePressPull") : t("steps.offsetFace.title");

  // The words of a distance that does not read, once the user has used the form. A 0 moves nothing, so it makes no step: the field says so.
  const errorText = (() => {
    const error = state.error;
    if (!state.touched || !error) return null;
    if (error.parse.error === "zero") return t("steps.offsetFace.errorZero");
    return quantityErrorText(t, error.parse, "length", comma);
  })();
  const why = invalidWords(t, state.invalid);
  const problem = failedProblem(failure);
  // A step that ended the body of the faces (body_ended) loses them; the sentence names the body and that step.
  const ended = endedBodyWords(t, doc, problem);
  const facesProblem = referenceProblemOf(problem, undefined, state.faces.map((f) => f.body));
  const facesLost = facesProblem === "lost" || facesProblem === "ambiguous";
  // Faces that are there but do not fit are said once, in the message line ("taugt nicht" is never called lost).
  const facesMisfit = facesProblem === "unsuitable" ? t("steps.offsetFace.facesUnsuitable") : null;
  // Nothing chosen yet is what the pick field says; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noFaces" ? null : why;
  const message: DialogMessage = {
    // Lost faces are said once, at their field.
    text: errorText ?? tooLarge ?? quietWhy ?? facesMisfit ?? t("steps.offsetFace.distanceTip"),
    problem: errorText !== null || tooLarge !== null || quietWhy !== null || facesMisfit !== null,
  };

  const scope = documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, ["distance"]));

  const fields: FieldSpec[] = [
    geomPickField({
      id: "faces",
      label: t("steps.offsetFace.faces"),
      want: "face",
      multiple: true,
      chosen: state.faces.map((f) => t("steps.offsetFace.faceChosen", { body: bodyName(f.body) })),
      emptyText: t("steps.offsetFace.facesNone"),
      tip: t("steps.offsetFace.facesTip"),
      testId: "offset-face-faces",
      onClear: () => command.setFaces([]),
      ...(facesLost
        ? {
            lost: {
              onRepick: () => command.setFaces([]),
              kind: facesProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const),
              text: facesProblem === "ambiguous" ? t("steps.offsetFace.facesAmbiguous") : (ended ?? t("steps.offsetFace.facesLost")),
            },
          }
        : {}),
    }),
    {
      type: "length",
      id: "distance",
      label: name,
      value: state.form.text,
      onChange: (text: string) => command.setText(text),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.offsetFace.fieldLabel", { name, unit }),
      invalid: state.touched && state.error !== null,
      names: { sign: "nonZero", settings, decimalComma: comma, scope },
      primary: true,
      testId: "offset-face-distance",
      decimal: comma ? ("comma" as const) : ("point" as const),
    },
    ...(limit
      ? [limitRow(t, { id: "distance-limit", testId: "offset-face-limit", name, answers: limit.answers, format, value: limit.value, setText: (text: string) => command.setText(text), slider: true, hot: limit.hot, onHover: limit.onHover })]
      : []),
  ];

  const canConfirm = state.faces.length > 0 && state.error === null && tooLarge === null && state.invalid === null && !state.confirming;
  const focusKey = state.faces.map((f) => `${f.body}:${f.face}`).join("|");

  return (
    <FeatureDialogPanel id="offset-face" failure={notice} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="offset-face"
        title={title}
        glyph={glyphOfTool(state.tool)}
        ariaLabel={title}
        closeLabel={t("steps.offsetFace.close", { title })}
        fields={fields}
        message={message}
        messageReserve={[...messageReserve(t, comma), ...limitReserve(t, ["length"], true)]}
        messageAfter="distance"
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
