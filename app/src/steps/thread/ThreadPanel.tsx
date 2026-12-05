// The dialog of the thread step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The
// cylindrical face (chosen with a click in the view), the side that follows from it, the standard, the size (typed by name, suggested from the face),
// the pitch and the tolerance class that follow from the size, and where the thread lies on the face. Every row has its room from the start, so
// nothing moves when a hint, a problem or a preview appears.
//
// A cosmetic thread does not change the body, a modelled one cuts its groove into it: the dialog says which in its hint, and from 30 turns that a
// modelled thread makes every rebuild slower. How a thread is drawn in the view is the display package (4h-v).
import { useMemo } from "react";
import { lengthNumberText, unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { lengthUnitOf } from "../../document/units.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { bodyNameOf } from "../common/geom-words.ts";
import { quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec, type SelectOption } from "../../ui/feature-dialog/index.ts";
import type { CommandFailure, ThreadCommand, ThreadState } from "./command.ts";
import { readSize, SLOW_TURNS, turnsOf, type ThreadLengthField } from "./form.ts";
import { failureText, messageReserve, invalidWords, ownProblemWords } from "./messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { minorDiameter, sizeFits, sizeText, standardOf, THREAD_STANDARDS } from "./standards.ts";
import { THREAD_GLYPH } from "./spec.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { namesEndedBody } from "../common/reference-problem.ts";

export interface ThreadPanelProps {
  command: ThreadCommand;
  state: ThreadState;
  doc: HalfCubeDocument;
}

const lostCodes = new Set(["reference_lost", "reference_ambiguous"]);
/** A lost or ambiguous face, or one whose body an earlier step ended (body_ended). */
const faceLostIn = (failure: CommandFailure | null, faceBody: string | undefined): "lost" | "ambiguous" | null => {
  if (failure?.kind !== "preview") return null;
  if (faceBody !== undefined && namesEndedBody(failure.problem, [faceBody])) return "lost";
  return lostCodes.has(failure.problem.code) ? (failure.problem.code === "reference_ambiguous" ? "ambiguous" : "lost") : null;
};

export function ThreadPanel({ command, state, doc }: ThreadPanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const scopeOf = (field: ThreadLengthField) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, [field]));
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const mm = (value: number) => `${lengthNumberText(value, settings, comma)} ${unitLabelOf(settings)}`;
  const full = state.form.full;
  const nameOf = (key: ThreadLengthField): string => t(key === "length" ? "steps.thread.length" : "steps.thread.offset");
  const invalidField = (key: string) => state.touched && state.errors.some((e) => e.key === key);

  // The words of a field that does not read, once the user has used the form.
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (!first) return null;
    if ("reason" in first) {
      if (first.reason === "negative") return t("steps.thread.errorOffsetNegative");
      return t(first.reason === "empty" ? "steps.thread.errorSizeEmpty" : "steps.thread.errorSizeUnknown", { text: state.form.texts.size.trim() });
    }
    const p = first.parse;
    if (p.error === "zero") return t("steps.thread.errorZero", { name: nameOf(first.key) });
    if (p.error === "notPositive") return t("steps.thread.errorPositive", { name: nameOf(first.key) });
    return quantityErrorText(t, p, "length", comma);
  })();
  // Nothing chosen yet is what the pick field says; it is not a problem to scold about.
  const why = state.invalid?.kind === "noFace" ? null : invalidWords(t, state.invalid);
  const lost = faceLostIn(failure, state.face?.body);
  const ended = endedBodyWords(t, doc, failure?.kind === "preview" ? failure.problem : null);
  const ownProblem = failure?.kind === "preview" ? ownProblemWords(t, failure.problem, doc, comma) : null;

  // What the view tells about the face against the size: a size that does not fit (a warning, the step is still allowed), a thread clipped to it.
  const size = readSize(state.form);
  const cylinder = state.cylinder;
  const misfit =
    cylinder && !("reason" in size) && size.diameter && !sizeFits({ name: size.name, diameter: size.diameter.value, pitch: size.pitch.value }, cylinder.diameter)
      ? t("steps.thread.sizeMismatch", { size: sizeText(size, comma), diameter: mm(cylinder.diameter) })
      : null;
  const extent = state.applied?.extent;
  const reach = extent && !extent.full ? (extent.offset?.value ?? 0) + extent.length.value : null;
  // The engine shortens such a thread to the face (ThreadGeometry.clipped); an offset past the face is its problem instead.
  const clipped = cylinder && reach !== null && reach > cylinder.length + 1e-6 ? t("steps.thread.clipped", { length: mm(cylinder.length) }) : null;
  const modelled = state.form.modelled;
  const appliedExtent = state.applied?.extent;
  const turns = "reason" in size ? null : turnsOf(size.pitch.value, appliedExtent && !appliedExtent.full ? appliedExtent.length.value : null, state.cylinder?.length ?? null);
  const kindHint = modelled ? (turns !== null && turns >= SLOW_TURNS ? t("steps.thread.hintSlow", { turns: String(Math.round(turns)) }) : t("steps.thread.hintModelled")) : t("steps.thread.hintCosmetic");
  const hint = `${t(state.internal ? "steps.thread.hintInner" : "steps.thread.hintOuter")} ${kindHint}`;
  const message: DialogMessage = {
    // A lost face is said once, at its field.
    text: errorText ?? why ?? ownProblem ?? misfit ?? clipped ?? hint,
    problem: errorText !== null || why !== null || ownProblem !== null,
  };

  const lengthField = (key: ThreadLengthField, primary: boolean): FieldSpec => {
    const label = nameOf(key);
    return {
      type: "length",
      id: key,
      label,
      value: state.form.texts[key],
      onChange: (text) => command.setText(key, text),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.thread.fieldLabel", { name: label, unit }),
      invalid: invalidField(key),
      names: { sign: key === "length" ? "positive" : "any", settings, decimalComma: comma, scope: scopeOf(key) },
      primary,
      // A thread over the whole face has no length, offset or start: those rows are not drawn (a deliberate switch of the extent, no room kept).
      hidden: full,
      collapse: true,
      testId: `thread-${key}`,
      decimal: comma ? ("comma" as const) : ("point" as const),
    };
  };

  const faceText = state.face ? t("steps.thread.faceChosen", { body: bodyNameOf(t, doc, state.face.body) }) : null;
  const standard = !("reason" in size) ? standardOf(size.standard) : undefined;
  // A standard of no table (a document from elsewhere) shows its stored name; while no size reads, the default standard is meant.
  const standardLabel = "reason" in size || standard ? t("steps.thread.standardIsoMetric") : size.standard;
  const pitchLabel = !("reason" in size) ? mm(size.pitch.value) : "–";
  // The sizes of the standard to choose from, and the size the form holds now (an existing step may hold one of no table: it is listed as it is).
  const sizeOptions: SelectOption[] = (standard ?? THREAD_STANDARDS.isoMetric).sizes.map((sz) => ({ value: sz.name, label: sizeText(sz, comma), testId: `thread-size-${sz.name}` }));
  const sizeValue = "reason" in size ? "" : size.name;
  if (sizeValue !== "" && !sizeOptions.some((o) => o.value === sizeValue)) sizeOptions.push({ value: sizeValue, label: sizeText({ name: sizeValue }, comma) });
  const majorDiameter = "reason" in size ? undefined : size.diameter?.value;
  const majorLabel = majorDiameter !== undefined ? mm(majorDiameter) : "–";
  const minorLabel = majorDiameter !== undefined && !("reason" in size) ? mm(minorDiameter({ diameter: majorDiameter, pitch: size.pitch.value })) : "–";
  const fitLabel = standard ? (state.internal ? standard.fit.inner : standard.fit.outer) : (state.keptFit ?? "–");

  const fields: FieldSpec[] = [
    geomPickField({
      id: "face",
      label: t("steps.thread.face"),
      want: "face",
      chosen: faceText ? [faceText] : [],
      emptyText: t("steps.thread.faceNone"),
      tip: t("steps.thread.faceTip"),
      testId: "thread-face",
      onClear: () => command.setFace(null),
      ...(lost ? { lost: { onRepick: () => command.setFace(null), text: lost === "ambiguous" ? t("steps.thread.faceAmbiguous") : (ended ?? t("steps.thread.faceLost")), kind: lost } } : {}),
    }),
    {
      type: "choice",
      id: "side",
      label: t("steps.thread.side"),
      ariaLabel: t("steps.thread.side"),
      value: state.internal ? "inner" : "outer",
      onChange: () => undefined,
      // The side follows from the face; both are shown so the dialog says which one it is.
      options: (["outer", "inner"] as const).map((side) => ({
        value: side,
        label: t(side === "inner" ? "steps.thread.sideInner" : "steps.thread.sideOuter"),
        disabled: true,
        hint: t("steps.thread.sideFollowsFace"),
        testId: `thread-side-${side}`,
      })),
    },
    { type: "value", id: "standard", label: t("steps.thread.standard"), text: standardLabel, testId: "thread-standard" },
    {
      type: "select",
      id: "size",
      label: t("steps.thread.size"),
      ariaLabel: t("steps.thread.size"),
      value: sizeValue,
      onChange: (name) => command.setText("size", sizeText({ name }, comma)),
      options: sizeOptions,
      placeholder: t("steps.thread.sizePlaceholder"),
      invalid: invalidField("size"),
      testId: "thread-size",
    },
    { type: "value", id: "pitch", label: t("steps.thread.pitch"), text: pitchLabel, mono: true, testId: "thread-pitch" },
    { type: "value", id: "majorDiameter", label: t("steps.thread.majorDiameter"), text: majorLabel, mono: true, testId: "thread-major-diameter" },
    { type: "value", id: "minorDiameter", label: t("steps.thread.minorDiameter"), text: minorLabel, mono: true, testId: "thread-minor-diameter" },
    { type: "value", id: "fit", label: t("steps.thread.fit"), text: fitLabel, testId: "thread-fit" },
    {
      type: "check",
      id: "modelled",
      label: t("steps.thread.execution"),
      text: t("steps.thread.modelled"),
      checked: modelled,
      onChange: (on) => command.setModelled(on),
      testId: "thread-modelled",
    },
    {
      type: "check",
      id: "full",
      label: t("steps.thread.extent"),
      text: t("steps.thread.full"),
      checked: full,
      onChange: (on) => command.setFull(on),
      testId: "thread-full",
    },
    lengthField("length", !full),
    lengthField("offset", false),
    {
      type: "check",
      id: "reversed",
      label: t("steps.thread.start"),
      text: t("steps.thread.reversed"),
      checked: state.form.reversed,
      onChange: (on) => command.setReversed(on),
      hidden: full,
      collapse: true,
      testId: "thread-reversed",
    },
  ];

  const canConfirm = state.errors.length === 0 && state.invalid === null && !state.confirming;
  const focusKey = state.face ? `${state.face.body}/${state.face.face}/${full ? "full" : "part"}` : full ? "full" : "part";

  return (
    <FeatureDialogPanel id="thread" failure={notice} failureReserve={failureReserve(t, "thread")}>
      <FeatureDialog
        id="thread"
        title={t("steps.thread.title")}
        glyph={THREAD_GLYPH}
        ariaLabel={t("steps.thread.dialogLabel")}
        closeLabel={t("steps.thread.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
        messageAfter="reversed"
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
