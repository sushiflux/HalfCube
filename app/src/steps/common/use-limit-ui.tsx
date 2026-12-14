// What a step's UI module adds to its dialog for the largest value of one field: the mark of the limiting place in the view and
// when it shows. The place is marked while the value is too large (it fails there), while it stands exactly at the largest value (a click on
// "max." took it: it shows why it ends there), and while the pointer is on the words "Kante 3 begrenzt" of the dialog.
import { useState, type ReactNode } from "react";
import type { Translate } from "../../i18n/core.ts";
import type { ModelView } from "../../model/index.ts";
import type { MaxResult, MaxValueService } from "../../model/max-value.ts";
import type { Viewport } from "../../viewport/types.ts";
import { LimitMark } from "./LimitMark.tsx";
import { limitDecimals, limitTolerance, placeText, shownLimit, toShown, type FieldLimit, type FieldValue, type LimitAnswers, type LimitFormat } from "./max-value-texts.ts";
import { useMaxValues, type MaxSearch } from "./use-max-value.ts";

export interface LimitUi {
  /** The place is marked now: the words in the dialog stand out. */
  hot: boolean;
  onHover: (hover: boolean) => void;
  /** The mark for the overlay of the view; null while nothing is marked. */
  mark: ReactNode;
}

/** Whether the place of an answer is marked for this value (see the head of the file). */
export function markShown(answer: MaxResult | null | undefined, value: FieldValue, format: LimitFormat, hover: boolean): boolean {
  if (!answer || answer.state !== "found" || !answer.limit?.point || value === null) return false;
  if (hover) return true;
  const magnitude = Math.abs(value);
  if (magnitude > answer.valid + 1e-9) return true;
  // At the largest shown value: the same number in the field's precision.
  const digits = limitDecimals(format);
  return Number(toShown(magnitude, format).toFixed(digits)) === shownLimit(answer.valid, format);
}

type LimitViewport = Pick<Viewport, "worldToClient" | "on"> | null;

/** The mark of one field's answer, or null when it is not shown. */
function markOf(t: Translate, viewport: LimitViewport, answers: LimitAnswers, value: FieldValue, format: LimitFormat, hover: boolean, testId: string): ReactNode {
  // An offset below zero is limited by the search down; every other value by the search up.
  const answer = value !== null && value < 0 ? answers.down : answers.up;
  if (!markShown(answer, value, format, hover) || !viewport || answer?.state !== "found" || !answer.limit?.point) return null;
  const title = placeText(t, answer);
  if (title === null) return null;
  const over = value !== null && Math.abs(value) > answer.valid + 1e-9;
  return <LimitMark viewport={viewport} point={answer.limit.point} title={title} sub={t(over ? "featureDialog.limit.markOver" : "featureDialog.limit.markHere")} over={over} testId={testId} />;
}

export function useLimitUi(input: { viewport: LimitViewport; t: Translate; answers: LimitAnswers; value: FieldValue; format: LimitFormat; testId: string }): LimitUi {
  const [hover, setHover] = useState(false);
  const mark = markOf(input.t, input.viewport, input.answers, input.value, input.format, hover, input.testId);
  return { hot: mark !== null, onHover: setHover, mark };
}

/** One field per set (a fillet's radius, a chamfer's distance): the answers and values of the sets, in their order. */
export interface SetLimits {
  answers: readonly LimitAnswers[];
  values: readonly FieldValue[];
}

/**
 * The same for the sets of a dialog (or any list of numbers): one mark at a time, of the item the pointer is on, else of the first whose place is to be
 * marked. `hot(i)` says whether item i's place is the one marked.
 */
export function useSetLimitUi(input: { viewport: LimitViewport; t: Translate; limits: SetLimits; format: LimitFormat | readonly LimitFormat[]; testId: string }): { hot: (i: number) => boolean; onHover: (i: number, hover: boolean) => void; mark: ReactNode } {
  const [hover, setHover] = useState<number | null>(null);
  const { limits, format, t, viewport } = input;
  const order = hover !== null ? [hover, ...limits.answers.keys()] : [...limits.answers.keys()];
  let marked: number | null = null;
  let mark: ReactNode = null;
  for (const i of order) {
    const answers = limits.answers[i];
    if (!answers) continue;
    // One format for every item, or one per item (a list of lengths and angles).
    const own = "kind" in format ? format : format[i];
    if (!own) continue;
    mark = markOf(t, viewport, answers, limits.values[i] ?? null, own, hover === i, input.testId);
    if (mark !== null) {
      marked = i;
      break;
    }
  }
  return { hot: (i) => i === marked, onHover: (i, on) => setHover((old) => (on ? i : old === i ? null : old)), mark };
}

/** One value field of a dialog whose largest value is searched (see useFieldLimits). */
export interface FieldLimitInput {
  /** The search may start: the dialog is open, its input chosen and the field is shown. */
  active: boolean;
  field: string;
  isolate?: string;
  /** See MaxSearch.absentUnit. */
  absentUnit?: "mm" | "deg";
  /**
   * The value can also go below zero: "always" starts both searches at once (an offset, a taper), "whenNegative" the one down only while the value
   * is below zero (a draft angle, whose usual side is the positive one), so the engine is not asked twice where once does.
   */
  down: "always" | "whenNegative" | "never";
  value: FieldValue;
}

/**
 * Everything the value fields of a dialog need for their limits (the searches, the answers, one mark): the same for several fields of one step (a
 * draft's two angles, an extrusion's two tapers). Each field is searched along its own value with the other numbers of the step as they stand; the
 * answer of a field therefore changes when another number is edited (its key holds them, the key of the edited field does not). One mark in the view
 * at a time, of the field the pointer is on, else of the first whose place is to be marked.
 */
export function useFieldLimits(input: {
  service: MaxValueService | undefined;
  view: ModelView;
  featureId: string | null;
  fields: readonly FieldLimitInput[];
  format: LimitFormat;
  viewport: LimitViewport;
  t: Translate;
  testId: string;
}): { limits: FieldLimit[]; mark: ReactNode } {
  const tolerance = limitTolerance(input.format);
  const wantDown = (f: FieldLimitInput) => f.down === "always" || (f.down === "whenNegative" && f.value !== null && f.value < 0);
  const searches = input.fields.flatMap((f): (MaxSearch | null)[] => {
    const base = { field: f.field, ...(f.isolate !== undefined ? { isolate: f.isolate } : {}), ...(f.absentUnit !== undefined ? { absentUnit: f.absentUnit } : {}), tolerance };
    return [f.active ? { ...base, direction: "up" as const } : null, f.active && wantDown(f) ? { ...base, direction: "down" as const } : null];
  });
  const answers = useMaxValues(input.service, input.view, input.featureId, searches);
  const all: LimitAnswers[] = input.fields.map((f, i) => {
    const up = answers[2 * i] ?? null;
    return wantDown(f) ? { up, down: answers[2 * i + 1] ?? null } : { up };
  });
  const ui = useSetLimitUi({ viewport: input.viewport, t: input.t, limits: { answers: all, values: input.fields.map((f) => f.value) }, format: input.format, testId: input.testId });
  return { limits: all.map((a, i) => ({ answers: a, value: input.fields[i]!.value, hot: ui.hot(i), onHover: (on: boolean) => ui.onHover(i, on) })), mark: ui.mark };
}

/** The limit of one value field: useFieldLimits for a dialog with a single one. */
export function useFieldLimit(input: {
  service: MaxValueService | undefined;
  view: ModelView;
  featureId: string | null;
  /** The search may start: the dialog is open and its input chosen. */
  active: boolean;
  field: string;
  isolate?: string;
  /** See MaxSearch.absentUnit. */
  absentUnit?: "mm" | "deg";
  down: "always" | "whenNegative" | "never";
  format: LimitFormat;
  value: FieldValue;
  viewport: LimitViewport;
  t: Translate;
  testId: string;
}): { limit: FieldLimit; mark: ReactNode } {
  const { service, view, featureId, format, viewport, t, testId } = input;
  const one: FieldLimitInput = { active: input.active, field: input.field, down: input.down, value: input.value };
  if (input.isolate !== undefined) one.isolate = input.isolate;
  if (input.absentUnit !== undefined) one.absentUnit = input.absentUnit;
  const { limits, mark } = useFieldLimits({ service, view, featureId: input.active ? featureId : null, fields: [one], format, viewport, t, testId });
  return { limit: limits[0]!, mark };
}
