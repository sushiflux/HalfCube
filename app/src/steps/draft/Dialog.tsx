// The dialog of the draft step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. Three things
// are chosen with clicks in the view (the faces to tilt, the neutral plane, optionally the pull direction); each row is a button that makes it the one
// the next click is for. Then the angle, and "both sides" with the angle of the other side. Every row has its room from the start, so nothing moves
// when a hint, a problem or a preview appears; only the switch "both sides" changes the rows on purpose (the second angle row comes and goes).
import { useMemo } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { limitProblem, limitReserve, limitRow, namedProblem, type FieldLimit } from "../common/max-value-texts.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { quantityErrorText } from "../../model/index.ts";
import { chosenTexts, DIRECTION_PICK_KINDS, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { bodyNameOf, stepGeomWords } from "../common/geom-words.ts";
import { failedProblem, namesObjectSteps, namesReferenceSteps, referenceProblemOf, type ReferenceProblem } from "../common/reference-problem.ts";
import type { DraftCommand, DraftState } from "./command.ts";
import { fieldPath, type AngleKey } from "./form.ts";
import { failureReserve, failureText, invalidWords, messageReserve } from "./messages.ts";
import { DRAFT_GLYPH } from "./spec.ts";

export interface DraftPanelProps {
  command: DraftCommand;
  state: DraftState;
  doc: HalfCubeDocument;
  /** The largest angle of each side the geometry allows and what its field reads to; absent: no limit rows. The second one is searched with both sides only. */
  limits?: { angle: FieldLimit; angle2: FieldLimit };
}

/** Which of the three references a problem of the engine is about: the stored reference names its field ("faces[0]", "neutral", "pull"). */
const FIELD_OF = (field: string): "faces" | "neutral" | "pull" | null => (field.startsWith("faces") ? "faces" : field.startsWith("neutral") ? "neutral" : field.startsWith("pull") ? "pull" : null);

export function DraftPanel({ command, state, doc, limits }: DraftPanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const format = { kind: "angle" as const, settings: doc.settings, decimalComma: comma };
  // An angle too large for the faces: said while typing, OK waits. The kernel's failure of that preview stays under the dialog (no preview).
  const tooLarge = (() => {
    for (const key of ["angle", "angle2"] as const) {
      const limit = limits?.[key];
      if (key === "angle2" && !state.twoSided) break;
      const said = limit ? limitProblem(t, limit.value, limit.answers, format) : null;
      // With both sides the sentence names the angle it is about.
      if (said !== null) return state.twoSided ? namedProblem(key === "angle" ? t("steps.draft.angle") : t("steps.draft.angle2"), said) : said;
    }
    return null;
  })();
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const twoSided = state.twoSided;
  const keys: readonly AngleKey[] = twoSided ? ["angle", "angle2"] : ["angle"];
  const nameOf = (key: AngleKey) => t(key === "angle" ? "steps.draft.angle" : "steps.draft.angle2");
  const errorOf = (key: AngleKey) => state.errors.find((e) => e.key === key);

  // The words of an angle that does not read, once the user has used the form (the first of the fields in use).
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (!first) return null;
    const name = nameOf(first.key);
    if (first.range) return t("steps.draft.errorRange", { name });
    if (first.parse?.error === "zero") return t("steps.draft.errorZero", { name });
    return first.parse ? quantityErrorText(t, first.parse, "angle", comma) : null;
  })();
  const why = invalidWords(t, state.invalid);
  // Nothing chosen yet is what the pick fields say; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noFaces" || state.invalid?.kind === "noNeutral" ? null : why;

  // What a failed step says about the references: which field it names, and whether it is lost, ambiguous or just does not fit.
  const problem = failedProblem(failure);
  const kind: ReferenceProblem | null = referenceProblemOf(problem);
  const named = FIELD_OF(problem?.reference?.field ?? "");
  const bodies = [...new Set(state.faces.map((f) => f.body))];
  // A failed earlier step the faces or a reference stand on (upstream_failed names it) is a lost reference of that field.
  const upstream = {
    faces: namesObjectSteps(problem, bodies, doc),
    neutral: namesReferenceSteps(problem, [state.neutral], doc),
    pull: namesReferenceSteps(problem, [state.pull], doc),
  };
  const stateOf = (field: "faces" | "neutral" | "pull"): ReferenceProblem | null => (upstream[field] ? "lost" : named === field ? kind : null);
  const faces = stateOf("faces");
  const neutral = stateOf("neutral");
  const pull = stateOf("pull");
  const gone = (p: ReferenceProblem | null) => p === "lost" || p === "ambiguous";
  // A step that ended the body a reference stands on (body_ended): the sentence names the body and that step, for whichever field it is lost.
  const ended = endedBodyWords(t, doc, problem);
  // A reference that is there but does not fit is said once, in the message line; its field stays as it is.
  const misfit = faces === "unsuitable" ? t("steps.draft.facesUnsuitable") : neutral === "unsuitable" ? t("steps.draft.neutralUnsuitable") : pull === "unsuitable" ? t("steps.draft.pullUnsuitable") : null;
  const message: DialogMessage = {
    // Lost references are said once, at their field.
    text: errorText ?? tooLarge ?? quietWhy ?? misfit ?? t(twoSided ? "steps.draft.hintTwoSided" : "steps.draft.hint"),
    problem: errorText !== null || tooLarge !== null || quietWhy !== null || misfit !== null,
  };

  const words = stepGeomWords(t, doc);
  const lost = (p: ReferenceProblem | null, onRepick: () => void, lostKey: "facesLost" | "neutralLost" | "pullLost", ambiguousKey: "facesAmbiguous" | "neutralAmbiguous" | "pullAmbiguous") =>
    gone(p) ? { lost: { onRepick, kind: p === "ambiguous" ? ("ambiguous" as const) : ("lost" as const), text: p === "ambiguous" ? t(`steps.draft.${ambiguousKey}`) : (ended ?? t(`steps.draft.${lostKey}`)) } } : {};

  const angleField = (key: AngleKey): FieldSpec => {
    const name = nameOf(key);
    return {
      type: "angle",
      id: key,
      label: name,
      value: state.form.texts[key],
      onChange: (text: string) => command.setText(key, text),
      unit: "°",
      ariaLabel: t("steps.draft.angleLabel", { name }),
      invalid: state.touched && errorOf(key) !== undefined,
      // The first angle is never 0 (a draft of 0 tilts nothing); the second one may be, that side then stays as it is.
      names: { sign: key === "angle" ? "nonZero" : "any", settings: doc.settings, decimalComma: comma, scope: documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, fieldPath(key))) },
      // The second angle exists only for both sides (a deliberate switch of the layout, so no room is kept).
      hidden: key === "angle2" && !twoSided,
      collapse: true,
      primary: key === keys[0],
      tip: t(key === "angle" ? "steps.draft.angleTip" : "steps.draft.angle2Tip"),
      testId: key === "angle" ? "draft-angle" : "draft-angle2",
      decimal: comma ? ("comma" as const) : ("point" as const),
    };
  };

  /** The slider and the line of one angle; the second angle has the line only (the knob of one would ask the search of the other again at every step), and only with both sides. */
  function limitRowOf(key: AngleKey): FieldSpec[] {
    const limit = limits?.[key];
    if (!limit) return [];
    return [
      limitRow(t, {
        id: `${key}-limit`,
        testId: key === "angle" ? "draft-limit" : "draft-limit-angle2",
        name: nameOf(key),
        answers: limit.answers,
        format,
        value: limit.value,
        setText: (text: string) => command.setText(key, text),
        slider: key === "angle",
        hot: limit.hot,
        onHover: limit.onHover,
        ...(key === "angle2" && !twoSided ? { hidden: true, collapse: true } : {}),
      }),
    ];
  }

  const fields: FieldSpec[] = [
    {
      ...geomPickField({
        id: "faces",
        label: t("steps.draft.faces"),
        want: "face",
        multiple: true,
        chosen: state.faces.map((f) => t("steps.draft.faceChosen", { body: bodyNameOf(t, doc, f.body) })),
        emptyText: t("steps.draft.facesNone"),
        tip: t("steps.draft.facesTip"),
        testId: "draft-faces",
        ...(state.faces.length > 0 ? { onClear: () => command.setFaces([]) } : {}),
        ...lost(faces, () => command.setFaces([]), "facesLost", "facesAmbiguous"),
      }),
      active: state.target === "faces",
      onActivate: () => command.setTarget("faces"),
    },
    {
      ...geomPickField({
        id: "neutral",
        label: t("steps.draft.neutral"),
        want: "plane",
        chosen: chosenTexts([state.neutral ?? undefined], words),
        emptyText: t("steps.draft.neutralNone"),
        tip: t("steps.draft.neutralTip"),
        testId: "draft-neutral",
        ...(state.neutral ? { onClear: () => command.setNeutral(null) } : {}),
        ...lost(neutral, () => command.setNeutral(null), "neutralLost", "neutralAmbiguous"),
      }),
      active: state.target === "neutral",
      onActivate: () => command.setTarget("neutral"),
    },
    {
      ...geomPickField({
        id: "pull",
        label: t("steps.draft.pull"),
        want: "plane",
        accepts: DIRECTION_PICK_KINDS,
        chosen: chosenTexts([state.pull ?? undefined], words),
        // Without a choice the pull direction is the normal of the neutral plane: the field says so instead of "nothing chosen".
        emptyText: t("steps.draft.pullFollows"),
        tip: t("steps.draft.pullTip"),
        testId: "draft-pull",
        ...(state.pull ? { onClear: () => command.setPull(null) } : {}),
        ...lost(pull, () => command.setPull(null), "pullLost", "pullAmbiguous"),
      }),
      active: state.target === "pull",
      onActivate: () => command.setTarget("pull"),
    },
    {
      type: "check",
      id: "flip",
      label: "",
      text: t("steps.draft.flip"),
      checked: state.flip,
      onChange: (checked: boolean) => command.setFlip(checked),
      tip: t("steps.draft.flipTip"),
      testId: "draft-flip",
    },
    angleField("angle"),
    ...limitRowOf("angle"),
    {
      type: "check",
      id: "twoSided",
      label: "",
      text: t("steps.draft.twoSided"),
      checked: twoSided,
      onChange: (checked: boolean) => command.setTwoSided(checked),
      tip: t("steps.draft.twoSidedTip"),
      testId: "draft-two-sided",
    },
    angleField("angle2"),
    ...limitRowOf("angle2"),
  ];

  const canConfirm = state.faces.length > 0 && state.neutral !== null && state.errors.length === 0 && tooLarge === null && state.invalid === null && !state.confirming;
  const focusKey = `${state.faces.map((f) => `${f.body}:${f.face}`).join("|")}#${state.neutral ? "n" : ""}${twoSided ? "2" : ""}`;

  return (
    <FeatureDialogPanel id="draft" failure={notice} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="draft"
        title={t("steps.draft.title")}
        glyph={DRAFT_GLYPH}
        ariaLabel={t("steps.draft.dialogLabel")}
        closeLabel={t("steps.draft.close")}
        fields={fields}
        message={message}
        messageReserve={[...messageReserve(t, comma), ...limitReserve(t, ["angle"], true, false, [t("steps.draft.angle"), t("steps.draft.angle2")])]}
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
