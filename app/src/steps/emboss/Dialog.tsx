// The dialog of the emboss step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The areas
// and the faces are chosen with clicks in the view, then the depth (10 mm to start, selected), the mode (raised or engraved) and the direction (the
// sketch normal unless a line, an edge, a construction axis or an origin axis is chosen). Every row has its room from the start, so nothing moves
// when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { lengthUnitOf } from "../../document/units.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { chosenTexts, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import type { EmbossCommand, EmbossState } from "./command.ts";
import { failureText, messageReserve, invalidWords } from "./messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { failedProblem, namesEndedBody, namesReferenceSteps, referenceProblemOf } from "../common/reference-problem.ts";
import { EMBOSS_GLYPH, EMBOSS_MODES, type EmbossMode } from "./spec.ts";

export interface EmbossPanelProps {
  command: EmbossCommand;
  state: EmbossState;
  doc: HalfCubeDocument;
  /** The text of each chosen area ("Fläche 2 · Skizze1"), in the order of the choice. */
  profileTexts: readonly string[];
}

const MODE_KEY: Readonly<Record<EmbossMode, "modeEmboss" | "modeEngrave">> = { emboss: "modeEmboss", engrave: "modeEngrave" };

export function EmbossPanel({ command, state, doc, profileTexts }: EmbossPanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const depthName = t("steps.emboss.depth");
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;

  // The words of a depth that does not read, once the user has used the form.
  const errorText = (() => {
    const error = state.error;
    if (!state.touched || !error) return null;
    if (error.error === "notPositive" || error.error === "zero") return t("steps.emboss.errorPositive", { name: depthName });
    return quantityErrorText(t, error, "length", comma);
  })();
  const problem = failedProblem(failure);
  const profileLost = problem?.code === "profile_not_found";
  const referenceProblem = referenceProblemOf(problem);
  // Which field failed: the stored reference says it (faces[i] or direction). A direction in the plane of the sketch has no stored reference to
  // name; the engine names "direction" in its refs instead (features/emboss_ops.cpp), and that is the one reason the fields prove.
  const field = problem?.reference?.field ?? "";
  const inPlane = referenceProblem === "unsuitable" && (problem?.refs ?? []).includes("direction");
  const gone = referenceProblem === "lost" || referenceProblem === "ambiguous";
  // A step that ended a body (body_ended) is told by the body it names: the body of a chosen face, or of the direction's reference.
  const ended = endedBodyWords(t, doc, problem);
  const endedFaces = namesEndedBody(problem, state.faces.map((f) => f.body));
  const endedDirection = !endedFaces && namesReferenceSteps(problem, [state.direction], doc);
  const directionLost = (gone && field.startsWith("direction")) || endedDirection;
  const facesLost = (gone && field.startsWith("faces")) || endedFaces;
  // A reference that is there but does not fit is said once, in the message line; its field stays as it is.
  const misfit = inPlane
    ? t("steps.emboss.directionInPlane")
    : referenceProblem !== "unsuitable"
      ? null
      : field.startsWith("direction")
        ? t("steps.emboss.directionUnsuitable")
        : field.startsWith("faces")
          ? t("steps.emboss.facesUnsuitable")
          : null;
  // Nothing chosen yet is what the pick fields say; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noProfile" || state.invalid?.kind === "noFaces" ? null : invalidWords(t, state.invalid);
  const message: DialogMessage = {
    // A lost reference is said once, at its field.
    text: errorText ?? quietWhy ?? misfit ?? t(state.embossMode === "engrave" ? "steps.emboss.hintEngrave" : "steps.emboss.hint"),
    problem: errorText !== null || quietWhy !== null || misfit !== null,
  };

  const scope = documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, ["depth"]));
  const words = stepGeomWords(t, doc);
  const direction = state.direction;

  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "profiles",
      label: t("steps.emboss.profiles"),
      kind: "profile",
      multiple: true,
      chosen: profileTexts,
      emptyText: t("steps.emboss.profilesNone"),
      tip: t("steps.emboss.profilesTip"),
      testId: "emboss-profiles",
      ...(state.profiles.length > 0 ? { onClear: () => command.setProfiles([]) } : {}),
      ...(profileLost ? { lost: { onRepick: () => command.setProfiles([]), text: t("steps.emboss.profileLost"), kind: "lost" as const } } : {}),
    },
    geomPickField({
      id: "faces",
      label: t("steps.emboss.faces"),
      want: "face",
      multiple: true,
      chosen: state.faces.map((f) => t("steps.emboss.faceChosen", { body: bodyName(f.body) })),
      emptyText: t("steps.emboss.facesNone"),
      tip: t("steps.emboss.facesTip"),
      testId: "emboss-faces",
      ...(state.faces.length > 0 ? { onClear: () => command.setFaces([]) } : {}),
      ...(facesLost
        ? { lost: { onRepick: () => command.setFaces([]), kind: referenceProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const), text: referenceProblem === "ambiguous" ? t("steps.emboss.facesAmbiguous") : (ended ?? t("steps.emboss.facesLost")) } }
        : {}),
    }),
    {
      type: "length",
      id: "depth",
      label: depthName,
      value: state.form.text,
      onChange: (text: string) => command.setText(text),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.emboss.fieldLabel", { name: depthName, unit }),
      invalid: state.touched && state.error !== null,
      names: { sign: "positive", settings, decimalComma: comma, scope },
      primary: true,
      testId: "emboss-depth",
      decimal: comma ? ("comma" as const) : ("point" as const),
    },
    {
      type: "choice",
      id: "mode",
      label: t("steps.emboss.mode"),
      ariaLabel: t("steps.emboss.mode"),
      value: state.embossMode,
      onChange: (value: string) => command.setMode(value as EmbossMode),
      options: EMBOSS_MODES.map((mode) => ({ value: mode, label: t(`steps.emboss.${MODE_KEY[mode]}`), testId: `emboss-mode-${mode}` })),
    },
    geomPickField({
      id: "direction",
      label: t("steps.emboss.direction"),
      want: "axis",
      chosen: chosenTexts([direction ?? undefined], words),
      emptyText: t("steps.emboss.directionNormal"),
      tip: t("steps.emboss.directionTip"),
      testId: "emboss-direction",
      ...(direction ? { onClear: () => command.setDirection(null) } : {}),
      ...(directionLost
        ? { lost: { onRepick: () => command.setDirection(null), text: referenceProblem === "ambiguous" ? t("steps.emboss.directionAmbiguous") : (ended ?? t("steps.emboss.directionLost")), kind: referenceProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const) } }
        : {}),
    }),
  ];

  const canConfirm = state.profiles.length > 0 && state.faces.length > 0 && state.error === null && state.invalid === null && !state.confirming;
  const focusKey = `${state.profiles.map((p) => p.region).join("+")}|${state.faces.map((f) => `${f.body}:${f.face}`).join("+")}`;

  return (
    <FeatureDialogPanel id="emboss" failure={notice} failureReserve={failureReserve(t, "emboss")}>
      <FeatureDialog
        id="emboss"
        title={t("steps.emboss.title")}
        glyph={EMBOSS_GLYPH}
        ariaLabel={t("steps.emboss.dialogLabel")}
        closeLabel={t("steps.emboss.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
        messageAfter="direction"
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
