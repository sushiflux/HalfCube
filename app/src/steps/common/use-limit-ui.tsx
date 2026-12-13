// What a step's UI module adds to its dialog for the largest value of one field (roadmap 3.4): the mark of the limiting place in the view and
// when it shows. The place is marked while the value is too large (it fails there), while it stands exactly at the largest value (a click on
// "max." took it: it shows why it ends there), and while the pointer is on the words "Kante 3 begrenzt" of the dialog.
import { useState, type ReactNode } from "react";
import type { Translate } from "../../i18n/core.ts";
import type { ModelView } from "../../model/index.ts";
import type { MaxResult, MaxValueService } from "../../model/max-value.ts";
import type { Viewport } from "../../viewport/types.ts";
import { LimitMark } from "./LimitMark.tsx";
import { limitDecimals, limitTolerance, placeText, shownLimit, toShown, type FieldLimit, type FieldValue, type LimitAnswers, type LimitFormat } from "./max-value-texts.ts";
import { useMaxValues } from "./use-max-value.ts";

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
 * The same for the sets of a dialog: one mark at a time, of the set the pointer is on, else of the first set whose place is to be marked. `hot(i)`
 * says whether set i's place is the one marked.
 */
export function useSetLimitUi(input: { viewport: LimitViewport; t: Translate; limits: SetLimits; format: LimitFormat; testId: string }): { hot: (i: number) => boolean; onHover: (i: number, hover: boolean) => void; mark: ReactNode } {
  const [hover, setHover] = useState<number | null>(null);
  const { limits, format, t, viewport } = input;
  const order = hover !== null ? [hover, ...limits.answers.keys()] : [...limits.answers.keys()];
  let marked: number | null = null;
  let mark: ReactNode = null;
  for (const i of order) {
    const answers = limits.answers[i];
    if (!answers) continue;
    mark = markOf(t, viewport, answers, limits.values[i] ?? null, format, hover === i, input.testId);
    if (mark !== null) {
      marked = i;
      break;
    }
  }
  return { hot: (i) => i === marked, onHover: (i, on) => setHover((old) => (on ? i : old === i ? null : old)), mark };
}

/**
 * Everything one value field needs for its limit (the searches, the answers, the mark), for a field that is not in a set. `down`: the value can also
 * go below zero ("always": both searches from the start, an offset; "whenNegative": the search down only while the value is below zero, a draft angle,
 * whose usual side is the positive one), so the engine is not asked twice where once does.
 */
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
  const tolerance = limitTolerance(input.format);
  const base = { field: input.field, ...(input.isolate !== undefined ? { isolate: input.isolate } : {}), ...(input.absentUnit !== undefined ? { absentUnit: input.absentUnit } : {}), tolerance };
  const wantDown = input.down === "always" || (input.down === "whenNegative" && input.value !== null && input.value < 0);
  const [up = null, down = null] = useMaxValues(input.service, input.view, input.active ? input.featureId : null, [
    input.active ? { ...base, direction: "up" as const } : null,
    input.active && wantDown ? { ...base, direction: "down" as const } : null,
  ]);
  const answers: LimitAnswers = wantDown ? { up, down } : { up };
  const ui = useLimitUi({ viewport: input.viewport, t: input.t, answers, value: input.value, format: input.format, testId: input.testId });
  return { limit: { answers, value: input.value, hot: ui.hot, onHover: ui.onHover }, mark: ui.mark };
}
