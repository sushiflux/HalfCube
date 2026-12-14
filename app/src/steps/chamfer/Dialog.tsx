// The dialog of the chamfer step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The edges
// are chosen with clicks in the view, in sets; each set has its kind (the same distance on both faces, two distances, a distance and an angle) and the
// numbers of its kind, and a check box to swap the faces the first distance measures on. Every row has its room from the start, so nothing moves when a
// hint, a problem or a preview appears; the rows of another kind of a set are left out when the kind is switched (a deliberate change of the content).
import { useMemo } from "react";
import { unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { lengthUnitOf } from "../../document/units.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec, type SetRowSpec, type SetSpec } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { limitProblem, limitReserve, limitRow, namedProblem, type FieldLimit } from "../common/max-value-texts.ts";
import { failedProblem, namesEndedBody, referenceProblemOf } from "../common/reference-problem.ts";
import type { ChamferCommand, ChamferState, SetState } from "./command.ts";
import type { SetForm } from "./form.ts";
import { failureReserve, failureText, fieldErrorText, fieldName, invalidWords, messageReserve } from "./messages.ts";
import { CHAMFER_GLYPH, CHAMFER_KINDS, type ChamferKind } from "./spec.ts";

export interface ChamferPanelProps {
  command: ChamferCommand;
  state: ChamferState;
  doc: HalfCubeDocument;
  /** Per set: the largest value of each number the geometry allows and what its field reads to; absent: no limit rows. */
  limits?: readonly ChamferSetLimits[];
}

/** The limits of one set by number: the first distance always, the second distance of two distances, the angle of a distance and an angle. */
export type ChamferSetLimits = Partial<Record<"distance" | "distance2" | "angle", FieldLimit>>;

const LIMITED = ["distance", "distance2", "angle"] as const;

const KIND_KEY: Readonly<Record<ChamferKind, "kindEqual" | "kindTwo" | "kindAngle">> = { equal: "kindEqual", twoDistances: "kindTwo", distanceAngle: "kindAngle" };
const KIND_TIP_KEY: Readonly<Record<ChamferKind, "kindEqualTip" | "kindTwoTip" | "kindAngleTip">> = { equal: "kindEqualTip", twoDistances: "kindTwoTip", distanceAngle: "kindAngleTip" };
const HINT_KEY: Readonly<Record<ChamferKind, "hintEqual" | "hintTwo" | "hintAngle">> = { equal: "hintEqual", twoDistances: "hintTwo", distanceAngle: "hintAngle" };

/** The set a lost or ambiguous reference of the engine's answer sits in (its 0-based position), or null when the problem names no set (every set then counts). */
function setOfReference(field: string | undefined): number | null {
  const m = field === undefined ? null : /^sets\[(\d+)\]/.exec(field);
  return m ? Number(m[1]) : null;
}

export function ChamferPanel({ command, state, doc, limits }: ChamferPanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const format = { kind: "length" as const, settings: doc.settings, decimalComma: comma };
  // The first set whose distance is too large for its edges: said while typing, OK waits. The kernel's failure of that preview stays under the dialog (no preview).
  const angleFormat = { kind: "angle" as const, settings: doc.settings, decimalComma: comma };
  const tooLarge = (() => {
    for (const [i, own] of (limits ?? []).entries()) {
      for (const field of LIMITED) {
        const limit = own[field];
        const said = limit ? limitProblem(t, limit.value, limit.answers, field === "angle" ? angleFormat : format) : null;
        if (said === null) continue;
        // Which number it is: said when the set has two (a second distance, an angle).
        const text = field === "distance" && state.sets[i]?.kind === "equal" ? said : namedProblem(fieldName(t, field, state.sets[i]?.kind === "twoDistances"), said);
        return state.sets.length > 1 ? t("featureDialog.limit.inSet", { n: i + 1, text }) : text;
      }
    }
    return null;
  })();
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const many = state.sets.length > 1;

  // The words of the first number that does not read, once the user has used the form: the set it sits in comes first when there are several.
  const errorText = (() => {
    if (!state.touched) return null;
    for (const [i, set] of state.sets.entries()) {
      for (const field of ["distance", "distance2", "angle"] as const) {
        const error = set.errors[field];
        if (!error) continue;
        const text = fieldErrorText(t, error, fieldName(t, field, set.kind === "twoDistances"), field === "angle" ? "angle" : "length", comma);
        return many ? t("steps.chamfer.errorInSet", { set: i + 1, text }) : text;
      }
    }
    return null;
  })();
  const why = invalidWords(t, state.invalid);
  // Nothing chosen yet is what the pick field says; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noEdges" ? null : why;
  const problem = failedProblem(failure);
  // A step that ended the body of a set's edges (body_ended) loses the edges of every set on that body; the engine names the body, not the set.
  const bodiesOfSet = (i: number) => (state.sets[i]?.edges ?? []).map((e) => e.body);
  const ended = endedBodyWords(t, doc, problem);
  const reference = referenceProblemOf(problem, undefined, state.sets.flatMap((_, i) => bodiesOfSet(i)));
  const lostSet = reference === "lost" || reference === "ambiguous" ? setOfReference(problem?.reference?.field) : undefined;
  const isLost = (i: number) => (ended !== null ? namesEndedBody(problem, bodiesOfSet(i)) : (reference === "lost" || reference === "ambiguous") && (lostSet === null || lostSet === i));
  // Edges that are there but do not fit are said once, in the message line; the engine finds the edges as a set, so today it answers only "lost".
  const misfit = reference === "unsuitable" ? t("steps.chamfer.edgesUnsuitable") : null;
  const active = state.sets[state.active] ?? state.sets[0];
  const hint = t(`steps.chamfer.${HINT_KEY[active?.kind ?? "equal"]}`);
  const message: DialogMessage = { text: errorText ?? tooLarge ?? quietWhy ?? misfit ?? hint, problem: errorText !== null || tooLarge !== null || quietWhy !== null || misfit !== null };

  const scopeOf = (i: number, field: keyof SetForm) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, ["sets", String(i), field]));

  const numberRow = (set: SetState, i: number, field: keyof SetForm): SetRowSpec => {
    const two = set.kind === "twoDistances";
    const name = fieldName(t, field, two);
    const shown = field === "distance" || (field === "distance2" && two) || (field === "angle" && set.kind === "distanceAngle");
    const angle = field === "angle";
    return {
      type: angle ? "angle" : "length",
      id: `${field}-${set.key}`,
      label: name,
      value: set.form[field].text,
      onChange: (text: string) => command.setText(i, field, text),
      unit: angle ? "°" : unitLabelOf(settings),
      ariaLabel: t("steps.chamfer.fieldLabel", { name, unit: angle ? "°" : unit }),
      invalid: state.touched && set.errors[field] !== undefined,
      ...(shown ? { names: { sign: "positive" as const, settings, decimalComma: comma, scope: scopeOf(i, field) } } : {}),
      ...(field === "distance" && i === 0 ? { primary: true } : {}),
      testId: `chamfer-${field}-${set.key}`,
      decimal: comma ? ("comma" as const) : ("point" as const),
      ...(shown ? {} : { hidden: true, collapse: true }),
    };
  };

  /** The slider and the line of one number of a set: the slider only under the first distance (the others depend on it, a slider on each would make each search the other again at every step of the knob), the line under each number the set has. */
  function limitRows(set: SetState, i: number, field: "distance" | "distance2" | "angle", slider: boolean): SetRowSpec[] {
    const limit = limits?.[i]?.[field];
    if (!limit) return [];
    // The limits of a set hold only the numbers its kind has, so the rows come and go with the kind like the number rows themselves.
    return [
      limitRow(t, {
        id: `${field}-limit-${set.key}`,
        testId: field === "distance" ? `chamfer-limit-${set.key}` : `chamfer-limit-${field}-${set.key}`,
        name: fieldName(t, field, set.kind === "twoDistances"),
        answers: limit.answers,
        format: field === "angle" ? angleFormat : format,
        value: limit.value,
        setText: (text: string) => command.setText(i, field, text),
        slider,
        hot: limit.hot,
        onHover: limit.onHover,
      }),
    ];
  }

  const sets: SetSpec[] = state.sets.map((set, i) => ({
    id: String(set.key),
    title: t("steps.chamfer.setTitle", { n: i + 1 }),
    active: i === state.active,
    onActivate: () => command.activate(i),
    ...(many ? { onRemove: () => command.removeSetAt(i) } : {}),
    fields: [
      geomPickField({
        id: `edges-${set.key}`,
        label: t("steps.chamfer.edges"),
        want: "edge",
        multiple: true,
        chosen: set.edges.map((e) => t("steps.chamfer.edgeChosen", { body: bodyName(e.body) })),
        emptyText: t("steps.chamfer.edgesNone"),
        tip: t("steps.chamfer.edgesTip"),
        testId: `chamfer-edges-${set.key}`,
        onClear: () => command.clearEdges(i),
        ...(isLost(i) ? { lost: { onRepick: () => command.clearEdges(i), kind: reference === "ambiguous" ? ("ambiguous" as const) : ("lost" as const), text: reference === "ambiguous" ? t("steps.chamfer.edgesAmbiguous") : (ended ?? t("steps.chamfer.edgesLost")) } } : {}),
      }),
      {
        type: "choice",
        id: `kind-${set.key}`,
        label: t("steps.chamfer.kind"),
        ariaLabel: t("steps.chamfer.kind"),
        value: set.kind,
        onChange: (value: string) => command.setKind(i, value as ChamferKind),
        options: CHAMFER_KINDS.map((kind) => ({ value: kind, label: t(`steps.chamfer.${KIND_KEY[kind]}`), tip: t(`steps.chamfer.${KIND_TIP_KEY[kind]}`), testId: `chamfer-kind-${kind}-${set.key}` })),
        vertical: true,
      },
      numberRow(set, i, "distance"),
      ...limitRows(set, i, "distance", true),
      numberRow(set, i, "distance2"),
      ...limitRows(set, i, "distance2", false),
      numberRow(set, i, "angle"),
      ...limitRows(set, i, "angle", false),
      {
        type: "check",
        id: `flip-${set.key}`,
        label: "",
        text: t("steps.chamfer.flip"),
        checked: set.flip,
        onChange: (checked: boolean) => command.setFlip(i, checked),
        tip: t("steps.chamfer.flipTip"),
        testId: `chamfer-flip-${set.key}`,
        ...(set.kind === "equal" ? { hidden: true, collapse: true } : {}),
      },
    ],
  }));

  const fields: FieldSpec[] = [{ type: "sets", id: "sets", label: t("steps.chamfer.setsLabel"), sets, add: { onAdd: () => command.addSet() }, testId: "chamfer-sets" }];

  const canConfirm = state.sets.some((s) => s.edges.length > 0) && !command.hasErrors() && tooLarge === null && state.invalid === null && !state.confirming;
  const focusKey = state.sets.map((s) => s.edges.map((e) => `${e.body}:${e.edge}`).join(",")).join("|");

  return (
    <FeatureDialogPanel id="chamfer" failure={notice} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="chamfer"
        title={t("steps.chamfer.title")}
        glyph={CHAMFER_GLYPH}
        ariaLabel={t("steps.chamfer.dialogLabel")}
        closeLabel={t("steps.chamfer.close")}
        fields={fields}
        message={message}
        messageReserve={[...messageReserve(t, comma), ...limitReserve(t, ["length", "angle"], false, true, [fieldName(t, "distance", true), fieldName(t, "distance2", true), fieldName(t, "angle", true)])]}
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
