// The dialog of the thread step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The
// cylindrical face (chosen with a click in the view), the side that follows from it, the standard, the size (suggested from the face), the pitch (a
// coarse or fine one of the size, or a pitch of the user's own in a field that comes with that choice), the designation and the tolerance class that
// follow from them, and where the thread lies on the face. Every row has its room from the start, so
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
import { readPitch, readSize, SLOW_TURNS, tableSize, turnsOf, type ThreadLengthField } from "./form.ts";
import { failureText, messageReserve, invalidWords, ownProblemWords } from "./messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { pitchNumber, samePitch, threadDesignation } from "../common/metric-pitches.ts";
import { minorDiameter, sizeFits, sizeText, standardOf, tablePitches, THREAD_STANDARDS } from "./standards.ts";
import { THREAD_GLYPH } from "./spec.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { namesEndedBody } from "../common/reference-problem.ts";

export interface ThreadPanelProps {
  command: ThreadCommand;
  state: ThreadState;
  doc: HalfCubeDocument;
}

/** The value of the list entry for a pitch of the user's own. */
const OWN_PITCH = "own";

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
  const nameOf = (key: ThreadLengthField): string => t(({ length: "steps.thread.length", offset: "steps.thread.offset", pitch: "steps.thread.pitchOwn" } as const)[key]);
  const invalidField = (key: string) => state.touched && state.errors.some((e) => e.key === key);

  // The words of a field that does not read, once the user has used the form.
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (!first) return null;
    if ("reason" in first) {
      // Rounded down, so the number the message names is one the field takes.
      if (first.reason === "tooLarge") return t("steps.thread.errorPitchTooLarge", { max: mm(Math.floor(first.max * 100) / 100), size: state.form.texts.size });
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
  const base = readSize(state.form);
  const pitchRead = "reason" in base ? null : readPitch(state.form, base, { settings, decimalComma: comma, scope: scopeOf });
  // The size with its pitch; null while one of the two does not read.
  const size = "reason" in base || !pitchRead?.ok ? null : { ...base, pitch: pitchRead.value };
  const designation = size ? threadDesignation(size.name, size.pitch.value, tableSize(size)?.pitch, comma) : "–";
  const cylinder = state.cylinder;
  const misfit =
    cylinder && size?.diameter && !sizeFits({ diameter: size.diameter.value, pitch: size.pitch.value }, cylinder.diameter)
      ? t("steps.thread.sizeMismatch", { size: designation, diameter: mm(cylinder.diameter) })
      : null;
  const extent = state.applied?.extent;
  const reach = extent && !extent.full ? (extent.offset?.value ?? 0) + extent.length.value : null;
  // The engine shortens such a thread to the face (ThreadGeometry.clipped); an offset past the face is its problem instead.
  const clipped = cylinder && reach !== null && reach > cylinder.length + 1e-6 ? t("steps.thread.clipped", { length: mm(cylinder.length) }) : null;
  const modelled = state.form.modelled;
  const appliedExtent = state.applied?.extent;
  const turns = !size ? null : turnsOf(size.pitch.value, appliedExtent && !appliedExtent.full ? appliedExtent.length.value : null, state.cylinder?.length ?? null);
  const kindHint = modelled ? (turns !== null && turns >= SLOW_TURNS ? t("steps.thread.hintSlow", { turns: String(Math.round(turns)) }) : t("steps.thread.hintModelled")) : t("steps.thread.hintCosmetic");
  const hint = `${t(state.internal ? "steps.thread.hintInner" : "steps.thread.hintOuter")} ${kindHint}`;
  const message: DialogMessage = {
    // A lost face is said once, at its field.
    text: errorText ?? why ?? ownProblem ?? misfit ?? clipped ?? hint,
    problem: errorText !== null || why !== null || ownProblem !== null,
  };

  const lengthField = (key: ThreadLengthField, primary: boolean, hidden: boolean): FieldSpec => {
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
      names: { sign: key === "offset" ? "any" : "positive", settings, decimalComma: comma, scope: scopeOf(key) },
      primary,
      // A thread over the whole face has no length, offset or start, and a pitch of the tables no field of its own: those rows are not drawn (a
      // deliberate switch, no room kept).
      hidden,
      collapse: true,
      testId: key === "pitch" ? "thread-pitch-value" : `thread-${key}`,
      decimal: comma ? ("comma" as const) : ("point" as const),
    };
  };

  const faceText = state.face ? t("steps.thread.faceChosen", { body: bodyNameOf(t, doc, state.face.body) }) : null;
  const standard = !("reason" in base) ? standardOf(base.standard) : undefined;
  // A standard of no table (a document from elsewhere) shows its stored name; while no size reads, the default standard is meant.
  const row = "reason" in base ? undefined : tableSize(base);
  const { tablePitch, customPitch } = state.form;
  const series = customPitch ? "standardIsoMetricOwn" : tablePitch === null || !row || samePitch(tablePitch, row.pitch) ? "standardIsoMetric" : "standardIsoMetricFine";
  const standardLabel = "reason" in base || standard ? t(`steps.thread.${series}`) : base.standard;
  // The pitches of the size: the coarse one first, then the fine ones (always in mm, like the standard names them), and one of the user's own.
  const pitchOptions: SelectOption[] = [
    ...(row ? tablePitches(row) : []).map((p, i) => ({
      value: String(p),
      label: t(i === 0 ? "steps.thread.pitchCoarse" : "steps.thread.pitchFine", { pitch: pitchNumber(p, comma) }),
      testId: `thread-pitch-${p}`,
    })),
    { value: OWN_PITCH, label: t("steps.thread.pitchOwn"), testId: "thread-pitch-own" },
  ];
  const pitchValue = customPitch ? OWN_PITCH : tablePitch !== null ? String(tablePitch) : row ? String(row.pitch) : "";
  // The sizes of the standard to choose from, and the size the form holds now (an existing step may hold one of no table: it is listed as it is).
  const sizeOptions: SelectOption[] = (standard ?? THREAD_STANDARDS.isoMetric).sizes.map((sz) => ({ value: sz.name, label: sizeText(sz, comma), testId: `thread-size-${sz.name}` }));
  const sizeValue = "reason" in base ? "" : base.name;
  if (sizeValue !== "" && !sizeOptions.some((o) => o.value === sizeValue)) sizeOptions.push({ value: sizeValue, label: sizeText({ name: sizeValue }, comma) });
  const majorDiameter = "reason" in base ? undefined : base.diameter?.value;
  const majorLabel = majorDiameter !== undefined ? mm(majorDiameter) : "–";
  const minorLabel = majorDiameter !== undefined && size ? mm(minorDiameter({ diameter: majorDiameter, pitch: size.pitch.value })) : "–";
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
    {
      type: "select",
      id: "pitchChoice",
      label: t("steps.thread.pitch"),
      ariaLabel: t("steps.thread.pitch"),
      value: pitchValue,
      onChange: (value) => command.setPitch(value === OWN_PITCH ? "custom" : Number(value)),
      options: pitchOptions,
      placeholder: "–",
      testId: "thread-pitch",
    },
    lengthField("pitch", false, !customPitch),
    { type: "value", id: "designation", label: t("steps.thread.designation"), text: designation, testId: "thread-designation" },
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
    lengthField("length", !full, full),
    lengthField("offset", false, full),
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
