// The dialog of the shell step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The faces
// that stay open are chosen with clicks in the view (the first one also chooses the body); the body can be chosen in its own field too, for a closed
// hollow body. Then the wall thickness and the side the wall grows to (into the body, out of it, half to each side). Every row has its room from the
// start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { unitLabelOf } from "../../document/display.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { lengthUnitOf } from "../../document/units.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec, type SelectOption } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { limitProblem, limitReserve, limitRow, type FieldLimit } from "../common/max-value-texts.ts";
import { bodyNameOf } from "../common/geom-words.ts";
import { failedProblem, namesEndedBody, referenceProblemOf } from "../common/reference-problem.ts";
import type { ShellCommand, ShellState } from "./command.ts";
import { failureReserve, failureText, invalidWords, messageReserve } from "./messages.ts";
import { SHELL_GLYPH, SHELL_SIDES, type ShellSide } from "./spec.ts";

export interface ShellPanelProps {
  command: ShellCommand;
  state: ShellState;
  doc: HalfCubeDocument;
  /** The largest thickness the geometry allows and the value the field reads to; absent: no limit row. */
  limit?: FieldLimit;
}

const SIDE_KEY: Readonly<Record<ShellSide, "sideInside" | "sideOutside" | "sideBoth">> = { inside: "sideInside", outside: "sideOutside", both: "sideBoth" };
const SIDE_TIP_KEY: Readonly<Record<ShellSide, "sideInsideTip" | "sideOutsideTip" | "sideBothTip">> = { inside: "sideInsideTip", outside: "sideOutsideTip", both: "sideBothTip" };

export function ShellPanel({ command, state, doc, limit }: ShellPanelProps) {
  const { t, decimalComma: comma } = useI18n();
  const newIn = useNewStepComponent();
  const format = { kind: "length" as const, settings: doc.settings, decimalComma: comma };
  // Too thick for the geometry: said while typing, OK waits. The kernel's own failure of that preview stays under the dialog (no preview).
  const tooLarge = limit ? limitProblem(t, limit.value, limit.answers, format) : null;
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const name = state.side === "both" ? t("steps.shell.thicknessTotal") : t("steps.shell.thickness");

  // The words of a thickness that does not read, once the user has used the form.
  const errorText = (() => {
    const error = state.error;
    if (!state.touched || !error) return null;
    if (error.kind === "tooThin") return t("steps.shell.errorTooThin", { name, min: comma ? "0,001 mm" : "0.001 mm" });
    if (error.parse.error === "notPositive" || error.parse.error === "zero") return t("steps.shell.errorPositive", { name });
    return quantityErrorText(t, error.parse, "length", comma);
  })();
  const why = invalidWords(t, state.invalid);
  const problem = failedProblem(failure);
  const facesProblem = referenceProblemOf(problem);
  // A step that ended the body (body_ended) takes its open faces with it, and the body field no longer offers the body: the faces are lost when
  // there are any, and the body field is marked either way (its own list cannot show a lost state, so the line says it as a problem when no face does).
  const ended = endedBodyWords(t, doc, problem);
  const bodyEnded = namesEndedBody(problem, state.body === null ? [] : [state.body]);
  const facesLost = facesProblem === "lost" || facesProblem === "ambiguous" || (bodyEnded && state.openFaces.length > 0);
  const bodyOnlyEnded = bodyEnded && state.openFaces.length === 0;
  // Faces that are there but do not fit are said once, in the message line; they are never called lost.
  const facesMisfit = facesProblem === "unsuitable" ? t("steps.shell.facesUnsuitable") : null;
  // Nothing chosen yet is what the hint over the view and the fields say; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noBody" ? null : why;
  const closed = state.body !== null && state.openFaces.length === 0;
  const message: DialogMessage = {
    // Lost faces are said once, at their field.
    text: errorText ?? tooLarge ?? quietWhy ?? facesMisfit ?? (bodyOnlyEnded ? ended : null) ?? t(closed ? "steps.shell.closedTip" : `steps.shell.${SIDE_TIP_KEY[state.side]}`),
    problem: errorText !== null || tooLarge !== null || quietWhy !== null || facesMisfit !== null || bodyOnlyEnded,
  };

  const offered = bodiesBefore(doc, state.mode === "edit" ? featureId : null, newIn);
  const bodyOptions: SelectOption[] = offered.map((id) => ({ value: id, label: bodyNameOf(t, doc, id), testId: `shell-body-${id}` }));
  const scope = documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, ["thickness"]));

  const fields: FieldSpec[] = [
    {
      type: "select",
      id: "body",
      label: t("steps.shell.body"),
      ariaLabel: t("steps.shell.body"),
      value: state.body ?? "",
      onChange: (id: string) => command.setBody(id === "" ? null : id),
      options: bodyOptions,
      placeholder: t("steps.shell.bodyNone"),
      empty: { text: t("steps.shell.noBody"), testId: "shell-no-body" },
      invalid: bodyEnded,
      typed: true,
      tip: t("steps.shell.bodyTip"),
      testId: "shell-body",
    },
    geomPickField({
      id: "openFaces",
      label: t("steps.shell.faces"),
      want: "face",
      multiple: true,
      chosen: state.openFaces.map(() => t("steps.shell.faceChosen")),
      emptyText: state.body === null ? t("steps.shell.facesNone") : t("steps.shell.facesClosed"),
      tip: t("steps.shell.facesTip"),
      testId: "shell-faces",
      onClear: () => command.setFaces([]),
      ...(facesLost
        ? { lost: { onRepick: () => command.setFaces([]), kind: facesProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const), text: facesProblem === "ambiguous" ? t("steps.shell.facesAmbiguous") : (ended ?? t("steps.shell.facesLost")) } }
        : {}),
    }),
    {
      type: "length",
      id: "thickness",
      label: name,
      value: state.form.text,
      onChange: (text: string) => command.setText(text),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.shell.fieldLabel", { name, unit }),
      invalid: state.touched && state.error !== null,
      names: { sign: "positive", settings, decimalComma: comma, scope },
      primary: true,
      testId: "shell-thickness",
      decimal: comma ? ("comma" as const) : ("point" as const),
    },
    ...(limit
      ? [limitRow(t, { id: "thickness-limit", testId: "shell-limit", name, answers: limit.answers, format, value: limit.value, setText: (text: string) => command.setText(text), slider: true, hot: limit.hot, onHover: limit.onHover })]
      : []),
    {
      type: "choice",
      id: "side",
      label: t("steps.shell.side"),
      ariaLabel: t("steps.shell.side"),
      value: state.side,
      onChange: (value: string) => command.setSide(value as ShellSide),
      options: SHELL_SIDES.map((side) => ({ value: side, label: t(`steps.shell.${SIDE_KEY[side]}`), testId: `shell-side-${side}` })),
    },
  ];

  const canConfirm = state.body !== null && state.error === null && tooLarge === null && state.invalid === null && !state.confirming;
  const focusKey = `${state.body ?? ""}|${state.openFaces.map((f) => f.face).join("|")}`;

  return (
    <FeatureDialogPanel id="shell" failure={notice} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="shell"
        title={t("steps.shell.title")}
        glyph={SHELL_GLYPH}
        ariaLabel={t("steps.shell.dialogLabel")}
        closeLabel={t("steps.shell.close")}
        fields={fields}
        message={message}
        messageReserve={[...messageReserve(t, comma), ...limitReserve(t, ["length"], false)]}
        messageAfter="side"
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
