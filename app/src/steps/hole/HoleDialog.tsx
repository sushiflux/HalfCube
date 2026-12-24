// The dialog of the hole step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. Where the
// holes go (circles of a sketch, or a face with two edges and two distances), the body they are cut into, the type (simple, counterbore,
// countersink), the size of the standard tables with its fit, the numbers, and the end (blind with an optional drill point, or through all).
// The rows of a value the choices do not read are left out, so changing a choice is the only thing that moves rows.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { GeomRef, HalfCubeDocument } from "../../document/types.ts";
import { lengthUnitOf } from "../../document/units.ts";
import type { Translate } from "../../i18n/core.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { problemText, quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { sketchElementName, stepGeomWords, stepNameOf } from "../common/geom-words.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, geomRefText, type DialogMessage, type FeatureFailure, type FieldSpec, type PickFieldSpec, type SelectOption } from "../../ui/feature-dialog/index.ts";
import type { HoleCommand, HoleFailure, HoleState } from "./hole-command.ts";
import type { HoleInvalid } from "./hole-editor.ts";
import { fieldsOf, HOLE_START, HOLE_TYPES, type FieldError, type HoleFieldId, type HoleFormProblem, type HoleType } from "./hole-form.ts";
import { CLEARANCE_FITS, coarsePitch, normalSize, type ClearanceFit } from "./standards.ts";
import { finePitches, pitchNumber, samePitch } from "../common/metric-pitches.ts";
import { failureReserve, namedTexts, quantityReserve } from "../common/message-reserve.ts";
import { endedBodyWords, endedBodyReserve } from "../common/ended-body.ts";
import { boundSlider } from "../common/max-value-texts.ts";
import { endedBodyOf, referenceProblemOf } from "../common/reference-problem.ts";

export interface HolePanelProps {
  command: HoleCommand;
  state: HoleState;
  doc: HalfCubeDocument;
}

/** The value of the list entry for the coarse pitch of the size. */
const COARSE = "coarse";

const TYPE_KEY: Record<HoleType, MessageKey> = {
  simple: "steps.hole.typeSimple",
  counterbore: "steps.hole.typeCounterbore",
  countersink: "steps.hole.typeCountersink",
};

const FIT_KEY: Record<ClearanceFit, MessageKey> = {
  fine: "steps.hole.fitFine",
  medium: "steps.hole.fitMedium",
  coarse: "steps.hole.fitCoarse",
};

const PROBLEM_KEY: Record<HoleFormProblem, MessageKey> = {
  cboreDiameter: "steps.hole.problemCboreDiameter",
  cboreDepth: "steps.hole.problemCboreDepth",
  csinkDiameter: "steps.hole.problemCsinkDiameter",
  csinkAngle: "steps.hole.problemCsinkAngle",
  csinkDepth: "steps.hole.problemCsinkDepth",
  tipAngle: "steps.hole.problemTipAngle",
  noThreadSize: "steps.hole.problemNoThreadSize",
};

/** The fields that are angles; every other numeric field is a length. */
const ANGLE_FIELDS: ReadonlySet<HoleFieldId> = new Set(["tipAngle", "countersinkAngle"]);

/** The words of a failure of the preview or of OK: a headline that says what failed and why, the code, the technical lines for the copy button. */
export function failureText(t: Translate, failure: HoleFailure, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure {
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      let headline: string;
      try {
        headline = problemText(t, problem, (id) => describeDocumentId(t, doc, id, decimalComma), { settings: doc.settings, decimalComma });
      } catch {
        // A code this version does not know: the engine's own text is better than nothing.
        headline = problem.message;
      }
      return {
        headline: t(rejected ? "steps.hole.commitFailedTitle" : "steps.hole.previewFailedTitle"),
        reason: headline,
        code: `HC-HOLE-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.hole.commitFailedLead" : "steps.hole.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.hole.engineTitle"),
        code: "HC-HOLE-ENGINE",
        details: [
          { kind: "text", text: t("steps.hole.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.hole.invalidTitle"), code: "HC-HOLE-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const fields = ["diameter", "depth", "tipAngle", "counterboreDiameter", "counterboreDepth", "countersinkDiameter", "countersinkAngle", "distance1", "distance2"] as const satisfies readonly HoleFieldId[];
  const names = fields.map((key) => t(`steps.hole.${key}`));
  return [
    t("steps.hole.hintPoints"),
    t("steps.hole.hintFace"),
    t("steps.hole.placeLost"),
    ...endedBodyReserve(t),
    t("steps.hole.placeUnsuitableFace"),
    t("steps.hole.placeUnsuitablePoints"),
    ...namedTexts(t, "steps.hole.errorPositive", names),
    ...namedTexts(t, "steps.hole.errorNegative", names),
    ...Object.values(PROBLEM_KEY).map((key) => t(key)),
    t("steps.hole.invalidNoPlacement"),
    t("steps.hole.invalidNoBody"),
    ...quantityReserve(t, ["length", "angle"], decimalComma),
  ];
}

/** Why OK is off for values that read, as the dialog says it; null when nothing is wrong. */
export function invalidWords(t: Translate, reason: HoleInvalid | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noPlacement":
      return t("steps.hole.invalidNoPlacement");
    case "noBody":
      return t("steps.hole.invalidNoBody");
    case "document":
      return reason.text;
  }
}

/** The words of a field that does not read, once the user has used the form. */
function fieldErrorText(t: Translate, name: string, error: FieldError, kind: "length" | "angle", comma: boolean, signed: boolean): string {
  if (error.error === "notPositive") return t(signed ? "steps.hole.errorNegative" : "steps.hole.errorPositive", { name });
  return quantityErrorText(t, error, kind, comma);
}

/**
 * The texts of the chosen places, in order, with the names the sketch gives its elements ("Mitte von Kreis 3 · Skizze2", "Punkt in Linie 4 ·
 * Skizze2"); any other point by the words of the dialogs. Never an internal id.
 */
export function holePointTexts(t: Translate, doc: HalfCubeDocument, points: readonly GeomRef[]): string[] {
  return points.map((p) =>
    p.kind === "sketchCurve"
      ? t("steps.hole.pointChosen", { sketch: stepNameOf(t, doc, p.sketch), curve: sketchElementName(t, doc, p.sketch, p.curve) })
      : p.kind === "sketchPoint"
        ? t("steps.hole.pointPicked", { sketch: stepNameOf(t, doc, p.sketch), point: sketchElementName(t, doc, p.sketch, p.point) })
        : geomRefText(p, stepGeomWords(t, doc)),
  );
}

export function HolePanel({ command, state, doc }: HolePanelProps) {
  const { t, decimalComma: comma } = useI18n();
  const newIn = useNewStepComponent();
  const form = state.form;
  const reading = state.reading;
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const featureId = state.featureId;
  const scopeOf = (field: HoleFieldId) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, [field]));
  if (!form || !reading) return null;

  const isTouched = (key: string) => state.touched.includes(key);
  const nameOf = (key: HoleFieldId): string => t(`steps.hole.${key}`);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const decimal = comma ? ("comma" as const) : ("point" as const);

  const errorText = (() => {
    for (const key of fieldsOf(form)) {
      const error = reading.errors[key];
      if (!error || !isTouched(key)) continue;
      const signed = key === "distance1" || key === "distance2";
      return fieldErrorText(t, nameOf(key), error, ANGLE_FIELDS.has(key) ? "angle" : "length", comma, signed);
    }
    const problem = reading.problems[0];
    return problem !== undefined && (problem !== "noThreadSize" || isTouched("size")) ? t(PROBLEM_KEY[problem]) : null;
  })();
  const why = invalidWords(t, state.invalid);
  const previewProblem = failure?.kind === "preview" ? failure.problem : null;
  // A step that ended a body (body_ended) takes the place with it: the face or edge on that body in the face mode, the body the hole is cut into
  // otherwise. The body row cannot show a lost state, so with no field of its own the line says it.
  const ended = endedBodyWords(t, doc, previewProblem);
  const endedBody = endedBodyOf(previewProblem)?.body;
  const endedAt = ((): "face" | "edge1" | "edge2" | "body" | null => {
    if (endedBody === undefined) return null;
    if (form.mode === "face") return form.face?.body === endedBody ? "face" : form.edge1?.body === endedBody ? "edge1" : form.edge2?.body === endedBody ? "edge2" : null;
    return form.body === endedBody ? "body" : null;
  })();
  const placeProblem = endedAt !== null ? "lost" : referenceProblemOf(previewProblem);
  const lostProblem = placeProblem === "lost" || placeProblem === "ambiguous" ? previewProblem : null;
  const lost = lostProblem !== null;
  // A place that is there but does not fit is said once, in the message line, and its field stays as it is. On a face that covers the face, its
  // edges and the distances alike (features/hole_ops.cpp: an edge that is not straight or not of the face, parallel edges, distances that put
  // the hole off the face); the fields of the problem do not tell these apart, so the words say what the place needs.
  const misfitField = placeProblem === "unsuitable" ? (previewProblem?.reference?.field ?? "") : null;
  // The stored reference names its field (placement.points[i], placement.face, placement.edge1 ...); without a name the mode says which.
  const misfitOnPoints = misfitField === "" ? form.mode !== "face" : (misfitField?.includes("points") ?? false);
  const placeMisfit = misfitField === null ? null : t(misfitOnPoints ? "steps.hole.placeUnsuitablePoints" : "steps.hole.placeUnsuitableFace");
  // The place that is lost: the engine names the stored reference (placement.face, placement.edge1 ...); without a name the field of the mode is meant.
  const lostPlace = ((): "points" | "face" | "edge1" | "edge2" | null => {
    if (lostProblem === null) return null;
    if (endedAt !== null) return endedAt === "body" ? null : endedAt;
    const field = lostProblem.reference?.field ?? "";
    if (field.includes("edge1")) return "edge1";
    if (field.includes("edge2")) return "edge2";
    if (field.includes("face")) return "face";
    if (field.includes("points")) return "points";
    return form.mode === "face" ? "face" : "points";
  })();
  const lostOf = (place: "points" | "face" | "edge1" | "edge2", repick: () => void): PickFieldSpec["lost"] =>
    lostPlace === place ? { onRepick: repick, text: ended ?? t("steps.hole.placeLost"), kind: lostProblem?.code === "reference_ambiguous" ? "ambiguous" : "lost" } : undefined;
  // A lost place is said once: at its field when the mode shows that field, else here.
  const lostAtField = lostPlace !== null && (form.mode === "face" ? lostPlace !== "points" : lostPlace === "points");
  const lostHere = lost && !lostAtField;
  const message: DialogMessage = {
    text: errorText ?? why ?? placeMisfit ?? (lostHere ? (ended ?? t("steps.hole.placeLost")) : form.mode === "face" ? t("steps.hole.hintFace") : t("steps.hole.hintPoints")),
    problem: errorText !== null || why !== null || placeMisfit !== null || lostHere,
  };

  const lengthField = (key: HoleFieldId, primary: boolean): FieldSpec => {
    const label = nameOf(key);
    const angle = ANGLE_FIELDS.has(key);
    const signed = key === "distance1" || key === "distance2";
    return {
      type: angle ? "angle" : "length",
      id: key,
      label,
      value: form[key],
      onChange: (text: string) => command.setText(key, text),
      unit: angle ? "°" : unitLabelOf(settings),
      ariaLabel: angle ? label : t("steps.hole.fieldLabel", { name: label, unit }),
      invalid: isTouched(key) && reading.errors[key] !== undefined,
      names: { sign: signed ? "any" : "positive", settings, decimalComma: comma, scope: scopeOf(key) },
      primary,
      testId: `hole-${key}`,
      decimal,
    };
  };

  const pointsText = holePointTexts(t, doc, form.points);
  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const faceMode = form.mode === "face";
  const blind = form.end === "blind";

  // The pitches of the size, always in mm like the standard names them: the coarse one, the fine ones, and a stored one of no table as it is.
  const coarse = coarsePitch(form.size);
  const fine = finePitches(normalSize(form.size) ?? "");
  const finer = form.pitch && !fine.some((p) => samePitch(p, form.pitch!.value)) ? [form.pitch.value] : [];
  const pitchOptions: SelectOption[] = [
    { value: COARSE, label: coarse === undefined ? "–" : t("steps.thread.pitchCoarse", { pitch: pitchNumber(coarse, comma) }), testId: "hole-pitch-coarse" },
    ...fine.map((p) => ({ value: String(p), label: t("steps.thread.pitchFine", { pitch: pitchNumber(p, comma) }), testId: `hole-pitch-${p}` })),
    ...finer.map((p) => ({ value: String(p), label: `${pitchNumber(p, comma)} mm` })),
  ];

  const fields: FieldSpec[] = [
    {
      type: "choice",
      id: "mode",
      label: t("steps.hole.placement"),
      ariaLabel: t("steps.hole.placement"),
      value: form.mode,
      onChange: (value) => command.setMode(value === "face" ? "face" : "points"),
      options: [
        { value: "points", label: t("steps.hole.modePoints"), testId: "hole-mode-points" },
        { value: "face", label: t("steps.hole.modeFace"), testId: "hole-mode-face" },
      ],
    },
    geomPickField({
      id: "points",
      label: t("steps.hole.points"),
      want: "curve",
      // The places are circles and arcs of a sketch; no body edge takes a hole.
      accepts: ["curve"],
      multiple: true,
      chosen: pointsText,
      emptyText: t("steps.hole.pointsNone"),
      tip: t("steps.hole.pointsTip"),
      testId: "hole-points",
      onClear: () => command.clearPoints(),
      lost: lostOf("points", () => command.clearPoints()),
      // The place is either the centres of sketch circles or a face with two edge distances (the bar "Ort"): the rows of the other one are not drawn.
      hidden: faceMode,
      collapse: true,
    }),
    geomPickField({
      id: "face",
      label: t("steps.hole.face"),
      want: "face",
      chosen: form.face ? [t("steps.hole.faceChosen", { body: bodyName(form.face.body) })] : [],
      emptyText: t("steps.hole.faceNone"),
      tip: t("steps.hole.faceTip"),
      testId: "hole-face",
      onClear: () => command.setFace(null),
      lost: lostOf("face", () => command.setFace(null)),
      hidden: !faceMode,
      collapse: true,
    }),
    geomPickField({
      id: "edge1",
      label: t("steps.hole.edge1"),
      want: "edge",
      chosen: form.edge1 ? [t("steps.hole.edgeChosen", { body: bodyName(form.edge1.body) })] : [],
      emptyText: form.face ? t("steps.hole.edgeNone") : t("steps.hole.edgeNeedsFace"),
      tip: t("steps.hole.edgeTip"),
      testId: "hole-edge1",
      onClear: () => command.setEdge(1, null),
      lost: lostOf("edge1", () => command.setEdge(1, null)),
      hidden: !faceMode,
      collapse: true,
    }),
    { ...lengthField("distance1", false), hidden: !faceMode, collapse: true },
    geomPickField({
      id: "edge2",
      label: t("steps.hole.edge2"),
      want: "edge",
      chosen: form.edge2 ? [t("steps.hole.edgeChosen", { body: bodyName(form.edge2.body) })] : [],
      emptyText: form.face ? t("steps.hole.edgeNone") : t("steps.hole.edgeNeedsFace"),
      tip: t("steps.hole.edgeTip"),
      testId: "hole-edge2",
      onClear: () => command.setEdge(2, null),
      lost: lostOf("edge2", () => command.setEdge(2, null)),
      hidden: !faceMode,
      collapse: true,
    }),
    { ...lengthField("distance2", false), hidden: !faceMode, collapse: true },
    {
      type: "targets",
      id: "targets",
      // A hole is cut into a body: the row asks for that body, not for one "to join to".
      label: t("steps.hole.target"),
      hidden: faceMode,
      operation: "join",
      ariaLabel: t("featureDialog.targets.label"),
      options: offered.map((id) => ({ id, name: bodyName(id) })),
      chosen: form.body === "" ? [] : [form.body],
      onChange: (ids) => command.setBody(ids[0] ?? ""),
      empty: { text: t("featureDialog.targets.none"), testId: "hole-no-target" },
      testIdPrefix: "hole-target",
    },
    {
      type: "choice",
      id: "holeType",
      label: t("steps.hole.type"),
      ariaLabel: t("steps.hole.type"),
      value: form.holeType,
      onChange: (value) => command.setHoleType(value as HoleType),
      options: HOLE_TYPES.map((type) => ({ value: type, label: t(TYPE_KEY[type]), testId: `hole-type-${type}` })),
    },
    {
      type: "text",
      id: "size",
      label: t("steps.hole.size"),
      value: form.size,
      onChange: (text) => command.setSize(text),
      ariaLabel: t("steps.hole.size"),
      invalid: isTouched("size") && reading.problems.includes("noThreadSize"),
      placeholder: t("steps.hole.sizePlaceholder"),
      testId: "hole-size",
    },
    {
      type: "choice",
      id: "fit",
      label: t("steps.hole.fit"),
      ariaLabel: t("steps.hole.fit"),
      value: form.fit,
      onChange: (value) => command.setFit(value as ClearanceFit),
      options: CLEARANCE_FITS.map((fit) => ({ value: fit, label: t(FIT_KEY[fit]), testId: `hole-fit-${fit}` })),
      // A threaded hole is drilled to the tap size: the clearance fit does not apply (a deliberate switch, the row is not drawn).
      hidden: form.threaded,
      collapse: true,
    },
    { type: "check", id: "threaded", label: t("steps.hole.thread"), text: t("steps.hole.threaded"), checked: form.threaded, onChange: (on) => command.setThreaded(on), testId: "hole-threaded" },
    {
      type: "select",
      id: "pitch",
      label: t("steps.thread.pitch"),
      ariaLabel: t("steps.thread.pitch"),
      value: form.pitch ? String(form.pitch.value) : COARSE,
      onChange: (value) => command.setPitch(value === COARSE ? null : Number(value)),
      options: pitchOptions,
      // Only a hole for a thread has a pitch (a deliberate switch, the row is not drawn).
      hidden: !form.threaded,
      collapse: true,
      testId: "hole-pitch",
    },
    lengthField("diameter", true),
    // The slider of the diameter: the hole has no largest value the engine searches, so it runs from 0 to a round bound over the
    // value the dialog opened with, without the warning stop and without a text row.
    {
      type: "limit",
      id: "diameter-slider",
      label: "",
      testId: "hole-diameter-limit",
      slider: boundSlider(t, {
        name: nameOf("diameter"),
        value: reading.values.diameter?.value ?? null,
        format: { kind: "length", settings, decimalComma: comma },
        setText: (text: string) => command.setText("diameter", text),
        min: 0,
        start: HOLE_START.diameterMm,
      }),
    },
    ...(form.holeType === "counterbore" ? [lengthField("counterboreDiameter", false), lengthField("counterboreDepth", false)] : []),
    ...(form.holeType === "countersink" ? [lengthField("countersinkDiameter", false), lengthField("countersinkAngle", false)] : []),
    {
      type: "choice",
      id: "end",
      label: t("steps.hole.end"),
      ariaLabel: t("steps.hole.end"),
      value: form.end,
      onChange: (value) => command.setEnd(value === "through" ? "through" : "blind"),
      options: [
        { value: "blind", label: t("steps.hole.endBlind"), testId: "hole-end-blind" },
        { value: "through", label: t("steps.hole.endThrough"), testId: "hole-end-through" },
      ],
    },
    ...(blind ? [lengthField("depth", false)] : []),
    ...(blind ? [{ type: "check", id: "tip", label: t("steps.hole.tip"), text: t("steps.hole.tipCheck"), checked: form.tip, onChange: (on: boolean) => command.setTip(on), testId: "hole-tip" } satisfies FieldSpec] : []),
    ...(blind && form.tip ? [lengthField("tipAngle", false)] : []),
  ];

  const canConfirm = reading.numbersOk && reading.missing === null && state.invalid === null && !state.confirming;

  return (
    <FeatureDialogPanel id="hole" failure={notice} failureReserve={failureReserve(t, "hole")}>
      <FeatureDialog
        id="hole"
        title={t("steps.hole.title")}
        glyph="fnHole"
        ariaLabel={t("steps.hole.dialogLabel")}
        closeLabel={t("steps.hole.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
        focusKey={`${form.mode}`}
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
