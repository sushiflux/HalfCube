// The dialog of the move step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The bodies
// are chosen with clicks in the view, then the kind of motion (move along X, Y and Z, turn about an axis, move from one point to another; a free
// motion made by the handles in the view shows as a text), its numbers or references, and whether the bodies are copied. The rows of the kinds the
// user did not choose are collapsed: the dialog is as tall as what the chosen kind needs, and no row moves while the user types, a hint, a
// problem or a preview appears.
import { useMemo } from "react";
import { unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { GeomRef, HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { quantityErrorText } from "../../model/index.ts";
import { chosenTexts, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { stepGeomWords, stepNameOf } from "../common/geom-words.ts";
import { failedProblem } from "../common/reference-problem.ts";
import { useNewComponent } from "../common/use-new-component.ts";
import type { MoveCommand, MoveState } from "./command.ts";
import type { MoveField } from "./form.ts";
import { failureReserve, failureText, invalidFailure, invalidWords, isNotChosenYet, messageReserve, motionProblemsOf, type GeomField } from "./messages.ts";
import { pickTargetOf } from "./pick.ts";
import { MOVE_AXES, MOVE_GLYPH, MOVE_KINDS, type MoveAxis, type MoveKind } from "./spec.ts";

export interface MovePanelProps {
  command: MoveCommand;
  state: MoveState;
  doc: HalfCubeDocument;
  /** The names of the chosen bodies, in the order of the choice. */
  objectTexts: readonly string[];
}

const KIND_KEY = { translate: "kindTranslate", rotate: "kindRotate", pointToPoint: "kindPointToPoint", free: "kindFree" } as const satisfies Readonly<Record<MoveKind, string>>;
const HINT_KEY = { translate: "hintTranslate", rotate: "hintRotate", pointToPoint: "hintPointToPoint", free: "hintFree" } as const satisfies Readonly<Record<MoveKind, string>>;
const DIR_KEY = { x: "dirX", y: "dirY", z: "dirZ" } as const satisfies Readonly<Record<MoveAxis, string>>;
const DIR_LABEL_KEY = { x: "dirXLabel", y: "dirYLabel", z: "dirZLabel" } as const satisfies Readonly<Record<MoveAxis, string>>;
const DIR_TIP_KEY = { x: "dirXTip", y: "dirYTip", z: "dirZTip" } as const satisfies Readonly<Record<MoveAxis, string>>;

export function MovePanel({ command, state, doc, objectTexts }: MovePanelProps) {
  const { t, language } = useI18n();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.copy, otherwise: "notCopy" });
  const comma = usesDecimalComma(language);
  const decimal = comma ? ("comma" as const) : ("point" as const);
  const failure = state.failure;
  // A failure of the preview or of OK; without one, a refusal of the document check that has no words of the dialog's own keeps its English
  // sentences copyable in the notice (never in the message line).
  const notice = useMemo(() => (failure ? failureText(t, "move", failure, doc, comma) : invalidFailure(t, "move", state.invalid)), [t, failure, doc, comma, state.invalid]);

  const { kind } = state;
  const target = pickTargetOf(state);
  const words = stepGeomWords(t, doc);

  // The names a formula in a field may use: the document's, this field's own slot as the one being edited.
  const scopeOf = (field: MoveField) => documentScope(doc, state.featureId === null ? undefined : fieldSlotId(state.featureId, field === "angle" ? ["transform", "angle"] : ["transform", "vector", field]));

  // What a failed preview says about the bodies and the references of the chosen kind.
  const problem = failedProblem(failure);
  const geoms: Partial<Record<GeomField, GeomRef | null>> = {
    axis: kind === "rotate" ? state.axis : null,
    from: kind === "pointToPoint" ? state.from : null,
    to: kind === "pointToPoint" ? state.to : null,
  };
  const found = motionProblemsOf(problem, state.objects, geoms, doc);
  // When an earlier step ended a body, the lost fields say which body and which step; every other loss keeps the field's own sentence.
  const ended = endedBodyWords(t, doc, problem);
  const lostKind = (field: GeomField) => (found.lost[field] === "ambiguous" ? ("ambiguous" as const) : ("lost" as const));
  const unsuitableText = found.unsuitable === null ? null : t(found.unsuitable === "axis" ? "steps.move.unsuitableAxis" : "steps.move.unsuitablePoint");

  const why = invalidWords(t, "move", state.invalid, doc);
  const quietWhy = isNotChosenYet(state.invalid) ? null : why;
  // The words of a field that does not read, once the user has used the form.
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (!first) return null;
    if (first.zeroVector || first.parse === null) return t("steps.move.errorZeroVector");
    return quantityErrorText(t, first.parse, first.key === "angle" ? "angle" : "length", comma);
  })();
  const message: DialogMessage = {
    // A lost reference is said once, at its field; one that is there but does not fit is said once, here, and its field stays as it is.
    text: errorText ?? quietWhy ?? unsuitableText ?? t(`steps.move.${HINT_KEY[kind]}`),
    problem: errorText !== null || quietWhy !== null || unsuitableText !== null,
  };

  const errorOf = (key: MoveField) => state.touched && state.errors.some((e) => e.key === key || (e.zeroVector === true && key !== "angle"));
  const unit = unitLabelOf(doc.settings);

  const lengthField = (key: MoveAxis): FieldSpec => ({
    type: "length",
    id: key,
    label: t(`steps.move.${DIR_KEY[key]}`),
    value: state.form.texts[key],
    onChange: (text) => command.setText(key, text),
    unit,
    ariaLabel: t(`steps.move.${DIR_LABEL_KEY[key]}`),
    invalid: errorOf(key),
    tip: t(`steps.move.${DIR_TIP_KEY[key]}`),
    names: { sign: "any", settings: doc.settings, decimalComma: comma, scope: scopeOf(key) },
    // Only one field takes the keyboard: the first length of a move, or the angle of a turn.
    primary: key === "x" && kind === "translate",
    hidden: kind !== "translate",
    collapse: true,
    testId: `move-${key}`,
    decimal,
  });

  const pickOf = (id: GeomField, geom: GeomRef | null, set: (g: GeomRef | null) => void, shown: boolean, extra: { label: string; none: string; tip: string; testId: string; lost: string; ambiguous: string; want: "axis" | "point" }): FieldSpec => ({
    ...geomPickField({
      id,
      label: extra.label,
      want: extra.want,
      chosen: chosenTexts([geom ?? undefined], words),
      emptyText: extra.none,
      tip: extra.tip,
      testId: extra.testId,
      hidden: !shown,
      collapse: true,
      ...(geom ? { onClear: () => set(null) } : {}),
      ...(found.lost[id] && geom ? { lost: { onRepick: () => set(null), text: ended ?? (found.lost[id] === "ambiguous" ? extra.ambiguous : extra.lost), kind: lostKind(id) } } : {}),
    }),
    active: shown && target === id,
    onActivate: () => command.activate(id),
  });

  const stepsOfProblem = (problem?.refs ?? []).map((id) => stepNameOf(t, doc, id)).join(", ");
  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "objects",
      label: t("steps.move.objects"),
      kind: "body",
      multiple: true,
      chosen: objectTexts,
      emptyText: t("steps.move.objectsNone"),
      tip: t("steps.move.objectsTip"),
      testId: "move-objects",
      active: target === "objects",
      onActivate: () => command.activate("objects"),
      ...(state.objects.length > 0 ? { onClear: () => command.clearObjects() } : {}),
      ...(found.objectsLost ? { lost: { onRepick: () => command.clearObjects(), text: ended ?? t("steps.move.objectsLost", { step: stepsOfProblem }), kind: "lost" as const } } : {}),
    },
    {
      type: "choice",
      id: "kind",
      label: t("steps.move.kind"),
      ariaLabel: t("steps.move.kind"),
      value: kind,
      onChange: (value) => command.setKind(value as MoveKind),
      // A free motion is made only by the handles in the view: it is offered while the step has one.
      options: [...MOVE_KINDS, ...(kind === "free" ? (["free"] as const) : [])].map((k) => ({ value: k, label: t(`steps.move.${KIND_KEY[k]}`), testId: `move-kind-${k}`, tip: t(`steps.move.${KIND_KEY[k]}Tip`) })),
      dense: true,
    },
    ...MOVE_AXES.map(lengthField),
    pickOf("axis", state.axis, (g) => command.setAxis(g), kind === "rotate", {
      label: t("steps.move.axis"),
      none: t("steps.move.axisNone"),
      tip: t("steps.move.axisTip"),
      testId: "move-axis",
      lost: t("steps.move.axisLost"),
      ambiguous: t("steps.move.axisAmbiguous"),
      want: "axis",
    }),
    {
      type: "angle",
      id: "angle",
      label: t("steps.move.angle"),
      value: state.form.texts.angle,
      onChange: (text) => command.setText("angle", text),
      unit: "°",
      ariaLabel: t("steps.move.angle"),
      invalid: errorOf("angle"),
      tip: t("steps.move.angleTip"),
      names: { sign: "nonZero", settings: doc.settings, decimalComma: comma, scope: scopeOf("angle") },
      primary: kind === "rotate",
      hidden: kind !== "rotate",
      collapse: true,
      testId: "move-angle",
      decimal,
    },
    pickOf("from", state.from, (g) => command.setFrom(g), kind === "pointToPoint", {
      label: t("steps.move.from"),
      none: t("steps.move.fromNone"),
      tip: t("steps.move.fromTip"),
      testId: "move-from",
      lost: t("steps.move.fromLost"),
      ambiguous: t("steps.move.fromAmbiguous"),
      want: "point",
    }),
    pickOf("to", state.to, (g) => command.setTo(g), kind === "pointToPoint", {
      label: t("steps.move.to"),
      none: t("steps.move.toNone"),
      tip: t("steps.move.toTip"),
      testId: "move-to",
      lost: t("steps.move.toLost"),
      ambiguous: t("steps.move.toAmbiguous"),
      want: "point",
    }),
    {
      type: "value",
      id: "free",
      label: t("steps.move.freeLabel"),
      text: t("steps.move.freeText"),
      tip: t("steps.move.freeTip"),
      testId: "move-free",
      hidden: kind !== "free",
      collapse: true,
    },
    {
      type: "check",
      id: "copy",
      label: t("steps.move.copyLabel"),
      text: t("steps.move.copy"),
      checked: state.copy,
      onChange: (checked) => command.setCopy(checked),
      tip: t("steps.move.copyTip"),
      testId: "move-copy",
    },
  ];

  const canConfirm = state.errors.length === 0 && state.invalid === null && !state.confirming;
  const focusKey = `${kind}|${state.objects.length > 0}`;

  return (
    <FeatureDialogPanel id="move" failure={notice} failureReserve={failureReserve(t, "move")}>
      <FeatureDialog
        id="move"
        title={t("steps.move.title")}
        glyph={MOVE_GLYPH}
        ariaLabel={t("steps.move.dialogLabel")}
        closeLabel={t("steps.move.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, "move", comma)}
        messageAfter="copy"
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
