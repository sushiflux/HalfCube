// The dialog of the fillet step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The edges
// are chosen with clicks in the view, in sets; each set has its radius and how the radius runs along the chain: the same everywhere, linear from the
// start of the chain to its end (two radii side by side), or support points (a place in percent and a radius per point). Every row has its room from
// the start, so nothing moves when a hint, a problem or a preview appears; the rows of another course of a set are left out when the course is
// switched, and point rows come and go with the number of points (both deliberate changes of the content).
import { useMemo } from "react";
import { unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { lengthUnitOf } from "../../document/units.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { cx } from "../../ui/cx.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec, type PairCell, type SetRowSpec, type SetSpec } from "../../ui/feature-dialog/index.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { bodyNameOf } from "../common/geom-words.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { limitProblem, limitReserve, limitRow, type FieldLimit } from "../common/max-value-texts.ts";
import { failedProblem, namesEndedBody, referenceProblemOf } from "../common/reference-problem.ts";
import type { FilletCommand, FilletState, SetState } from "./command.ts";
import { fieldPath, pointKey, type FieldKey } from "./form.ts";
import { failureReserve, failureText, firstFieldError, hintKey, invalidWords, messageReserve } from "./messages.ts";
import { FILLET_GLYPH, MAX_DIALOG_POINTS, RADIUS_MODES, type RadiusMode } from "./spec.ts";

export interface FilletPanelProps {
  command: FilletCommand;
  state: FilletState;
  doc: HalfCubeDocument;
  /**
   * Per set: the largest radius the geometry allows (roadmap 3.4), which field it is for (the radius, or the end radius of a linear course) and what
   * that field reads to; null for a set without a search (support points). Absent: no limit rows.
   */
  limits?: readonly (FilletLimit | null)[];
}

/** The limit of one set and the field it belongs to. */
export interface FilletLimit extends FieldLimit {
  key: "radius" | "end";
}

const MODE_KEY: Readonly<Record<RadiusMode, "modeConstant" | "modeLinear" | "modePoints">> = { constant: "modeConstant", linear: "modeLinear", points: "modePoints" };
const MODE_TIP_KEY: Readonly<Record<RadiusMode, "modeConstantTip" | "modeLinearTip" | "modePointsTip">> = {
  constant: "modeConstantTip",
  linear: "modeLinearTip",
  points: "modePointsTip",
};

/** The set a lost or ambiguous reference of the engine's answer sits in (its 0-based position), or null when the problem names no set (every set then counts). */
function setOfReference(field: string | undefined): number | null {
  const m = field === undefined ? null : /^sets\[(\d+)\]/.exec(field);
  return m ? Number(m[1]) : null;
}

export function FilletPanel({ command, state, doc, limits }: FilletPanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const format = { kind: "length" as const, settings: doc.settings, decimalComma: comma };
  // The first set whose radius is too large for its edges: said while typing, OK waits. The kernel's failure of that preview stays under the dialog (no preview).
  const tooLarge = (() => {
    for (const [i, limit] of (limits ?? []).entries()) {
      const text = limit ? limitProblem(t, limit.value, limit.answers, format) : null;
      if (text !== null) return state.sets.length > 1 ? t("featureDialog.limit.inSet", { n: i + 1, text }) : text;
    }
    return null;
  })();
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const featureId = state.featureId;
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const many = state.sets.length > 1;

  // The words of the first number that does not read, once the user has used the form: the set it sits in comes first when there are several.
  const errorText = state.touched ? firstFieldError(t, state.sets, comma) : null;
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
  const misfit = reference === "unsuitable" ? t("steps.fillet.edgesUnsuitable") : null;
  const active = state.sets[state.active] ?? state.sets[0];
  const message: DialogMessage = {
    text: errorText ?? tooLarge ?? quietWhy ?? misfit ?? t(hintKey(active?.mode ?? "constant")),
    problem: errorText !== null || tooLarge !== null || quietWhy !== null || misfit !== null,
  };

  const scopeOf = (i: number, key: FieldKey) => {
    const path = fieldPath(i, key);
    return documentScope(doc, featureId === null || path === null ? undefined : fieldSlotId(featureId, path));
  };
  const invalid = (set: SetState, key: FieldKey) => state.touched && set.errors[key] !== undefined;
  const decimal = comma ? ("comma" as const) : ("point" as const);

  /** A radius cell: a length with the names of the document. */
  const radiusCell = (set: SetState, i: number, key: FieldKey, name: string, tip: string, testId: string, primary: boolean): PairCell => {
    const text = key === "radius" ? set.form.radius.text : key === "end" ? set.form.end.text : (set.form.points[Number(/^point(\d+)/.exec(key)?.[1] ?? -1)]?.radius.text ?? "");
    return {
      type: "length",
      value: text,
      onChange: (value: string) => command.setText(i, key, value),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.fillet.fieldLabel", { name, unit }),
      invalid: invalid(set, key),
      names: { sign: "positive", settings, decimalComma: comma, scope: scopeOf(i, key) },
      ...(primary ? { primary: true } : {}),
      tip,
      testId,
      decimal,
    };
  };

  const setRows = (set: SetState, i: number): SetRowSpec[] => {
    const mode = set.mode;
    const first = i === 0;
    const linear = mode === "linear";
    const points = mode === "points";
    const radiusName = t(points ? "steps.fillet.radiusEnds" : "steps.fillet.radius");
    const rows: SetRowSpec[] = [
      geomPickField({
        id: `edges-${set.key}`,
        label: t("steps.fillet.edges"),
        want: "edge",
        multiple: true,
        chosen: set.edges.map((e) => t("steps.fillet.edgeChosen", { body: bodyNameOf(t, doc, e.body) })),
        emptyText: t("steps.fillet.edgesNone"),
        tip: t("steps.fillet.edgesTip"),
        testId: `fillet-edges-${set.key}`,
        onClear: () => command.clearEdges(i),
        ...(isLost(i)
          ? {
              lost: {
                onRepick: () => command.clearEdges(i),
                kind: reference === "ambiguous" ? ("ambiguous" as const) : ("lost" as const),
                text: reference === "ambiguous" ? t("steps.fillet.edgesAmbiguous") : (ended ?? t("steps.fillet.edgesLost")),
              },
            }
          : {}),
      }),
      {
        type: "choice",
        id: `mode-${set.key}`,
        label: t("steps.fillet.mode"),
        ariaLabel: t("steps.fillet.mode"),
        value: mode,
        onChange: (value: string) => command.setMode(i, value as RadiusMode),
        options: RADIUS_MODES.map((m) => ({ value: m, label: t(`steps.fillet.${MODE_KEY[m]}`), tip: t(`steps.fillet.${MODE_TIP_KEY[m]}`), testId: `fillet-mode-${m}-${set.key}` })),
        dense: true,
        trailing: ({ focusPrimary }) => {
          const turnable = mode !== "constant";
          return (
            <Tip label={turnable ? t("steps.fillet.reverseTip") : t("steps.fillet.reverseConstant")} align="start">
              <button
                type="button"
                aria-label={t("steps.fillet.reverse")}
                disabled={!turnable}
                onClick={(event) => {
                  command.reverse(i);
                  // A mouse click hands the keyboard back to the field (a key press stays on the button, as keyboard users expect).
                  if (event.detail > 0) focusPrimary();
                }}
                data-testid={`fillet-reverse-${set.key}`}
                className={cx(
                  "relative inline-grid size-7 cursor-pointer place-items-center overflow-hidden rounded-ctl border border-line-strong bg-surface text-[15px] text-muted",
                  "hover:bg-surface-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-surface disabled:hover:text-muted",
                )}
              >
                <Glyph name="flip" />
              </button>
            </Tip>
          );
        },
      },
      // The radius alone: the same radius everywhere, or the radius at both ends of a course by points.
      {
        id: `radius-${set.key}`,
        label: radiusName,
        ...radiusCell(set, i, "radius", radiusName, t(points ? "steps.fillet.radiusEndsTip" : "steps.fillet.radiusTip"), `fillet-radius-${set.key}`, first && !linear),
        ...(linear ? { hidden: true, collapse: true } : {}),
      },
      // Linear: the radius at the start and at the end of the chain, side by side.
      { type: "columns", id: `ends-${set.key}`, label: "", captions: [t("steps.fillet.columnStart"), t("steps.fillet.columnEnd")], ...(linear ? {} : { hidden: true, collapse: true }) },
      {
        type: "pair",
        id: `linear-${set.key}`,
        label: t("steps.fillet.radius"),
        first: radiusCell(set, i, "radius", t("steps.fillet.columnStart"), t("steps.fillet.startTip"), `fillet-start-${set.key}`, first && linear),
        second: radiusCell(set, i, "end", t("steps.fillet.columnEnd"), t("steps.fillet.endTip"), `fillet-end-${set.key}`, false),
        ...(linear ? {} : { hidden: true, collapse: true }),
      },
      // The largest radius: a slider and the line for the same radius everywhere, the line alone under the two ends of a linear course (two sliders
      // would confuse); support points have none. Switching the course is a deliberate change of the content, so the row comes and goes with it.
      ...limitRows(set, i),
      // Points: how many, then a place and a radius per point.
      {
        type: "choice",
        id: `count-${set.key}`,
        label: t("steps.fillet.pointCount"),
        ariaLabel: t("steps.fillet.pointCount"),
        value: String(set.form.points.length),
        onChange: (value: string) => command.setPointCount(i, Number(value)),
        options: Array.from({ length: Math.max(MAX_DIALOG_POINTS, set.form.points.length) }, (_, k) => ({
          value: String(k + 1),
          label: String(k + 1),
          tip: t("steps.fillet.pointCountTip"),
          testId: `fillet-count-${k + 1}-${set.key}`,
        })),
        dense: true,
        ...(points ? {} : { hidden: true, collapse: true }),
      },
      { type: "columns", id: `points-${set.key}`, label: "", captions: [t("steps.fillet.columnAt"), t("steps.fillet.columnRadius")], ...(points ? {} : { hidden: true, collapse: true }) },
    ];
    if (points) {
      set.form.points.forEach((p, k) => {
        const atKey = pointKey(k, "at");
        const atName = t("steps.fillet.atName", { n: k + 1 });
        rows.push({
          type: "pair",
          id: `point-${set.key}-${k}`,
          label: t("steps.fillet.point", { n: k + 1 }),
          first: {
            type: "number",
            value: p.at.text,
            onChange: (value: string) => command.setText(i, atKey, value),
            unit: "%",
            ariaLabel: t("steps.fillet.percentLabel", { name: atName }),
            invalid: invalid(set, atKey),
            tip: t("steps.fillet.atTip"),
            testId: `fillet-at-${set.key}-${k}`,
            decimal,
          },
          second: radiusCell(set, i, pointKey(k, "radius"), t("steps.fillet.pointRadiusName", { n: k + 1 }), t("steps.fillet.pointRadiusTip"), `fillet-point-radius-${set.key}-${k}`, false),
        });
      });
    }
    return rows;
  };

  function limitRows(set: SetState, i: number): SetRowSpec[] {
    const limit = limits?.[i];
    if (!limits || set.mode === "points") return [];
    const key = limit?.key ?? "radius";
    return [
      limitRow(t, {
        id: `radius-limit-${set.key}`,
        testId: `fillet-limit-${set.key}`,
        name: t(set.mode === "linear" ? (key === "end" ? "steps.fillet.columnEnd" : "steps.fillet.columnStart") : "steps.fillet.radius"),
        answers: limit?.answers ?? { up: null },
        format,
        value: limit?.value ?? null,
        setText: (text: string) => command.setText(i, key, text),
        slider: set.mode === "constant",
        hot: limit?.hot ?? false,
        onHover: limit?.onHover ?? (() => {}),
      }),
    ];
  }

  const sets: SetSpec[] = state.sets.map((set, i) => ({
    id: String(set.key),
    title: t("steps.fillet.setTitle", { n: i + 1 }),
    active: i === state.active,
    onActivate: () => command.activate(i),
    ...(many ? { onRemove: () => command.removeSetAt(i) } : {}),
    fields: setRows(set, i),
  }));

  const fields: FieldSpec[] = [{ type: "sets", id: "sets", label: t("steps.fillet.setsLabel"), sets, add: { onAdd: () => command.addSet() }, testId: "fillet-sets" }];

  const canConfirm = state.sets.some((s) => s.edges.length > 0) && !command.hasErrors() && tooLarge === null && state.invalid === null && !state.confirming;
  const focusKey = state.sets.map((s) => `${s.mode}:${s.edges.map((e) => `${e.body}:${e.edge}`).join(",")}`).join("|");

  return (
    <FeatureDialogPanel id="fillet" failure={notice} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="fillet"
        title={t("steps.fillet.title")}
        glyph={FILLET_GLYPH}
        ariaLabel={t("steps.fillet.dialogLabel")}
        closeLabel={t("steps.fillet.close")}
        fields={fields}
        message={message}
        messageReserve={[...messageReserve(t, comma), ...limitReserve(t, ["length"], false, true)]}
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
