// The words and numbers of the largest value under a value field: how the answer of the engine (model/max-value.ts)
// becomes the two rows of the dialog (a `limit` field: slider and "max. 17,07 mm · Kante 3 begrenzt"), the check while typing ("Zu groß: 18 mm,
// höchstens 17,07 mm möglich.") and the value a click on "max." takes. Pure functions, no React.
//
// The engine searches in mm and degrees; the dialog shows the document unit with the document's decimals. The largest value is always rounded
// DOWN to those decimals (17.0711 shows and takes 17.07, never 17.08, which would fail), the smallest one (an offset inward) toward zero.
import type { DocumentSettings } from "../../document/types.ts";
import { angleDecimalsOf, lengthDecimalsOf, lengthUnitInfo, lengthUnitOf, mmToUnit } from "../../document/units.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MaxResult } from "../../model/max-value.ts";
import type { LimitFieldSpec, LimitLineTexts, LimitSlider } from "../../ui/feature-dialog/index.ts";

export type LimitKind = "length" | "angle";

export interface LimitFormat {
  kind: LimitKind;
  settings: DocumentSettings;
  decimalComma: boolean;
}

/** The decimals the field shows. */
export function limitDecimals(f: LimitFormat): number {
  return f.kind === "angle" ? angleDecimalsOf(f.settings) : lengthDecimalsOf(f.settings);
}

/** A magnitude in mm or degrees as the number of the field's unit. */
export function toShown(value: number, f: LimitFormat): number {
  return f.kind === "angle" ? value : mmToUnit(value, lengthUnitOf(f.settings));
}

/** Rounded down (toward minus infinity) to `decimals`; a hair of floating noise does not cost a digit (17.07 stays 17.07). */
export function floorTo(value: number, decimals: number): number {
  const scale = 10 ** decimals;
  return Math.floor(value * scale + 1e-7) / scale;
}

/** The largest shown number that is not above `value` (in mm or degrees): what "max." shows and takes. */
export function shownLimit(value: number, f: LimitFormat): number {
  return floorTo(toShown(value, f), limitDecimals(f));
}

/** A shown number as the field writes it, with all decimals of the precision ("17,07", "20,00" stays "20" in the field, see fieldText). */
function fixedText(n: number, decimals: number, comma: boolean): string {
  const text = (n === 0 ? 0 : n).toFixed(decimals).replace("-", "−");
  return comma ? text.replace(".", ",") : text;
}

/** A shown number with its unit, every decimal of the precision kept ("17,07 mm", "6,20 mm", "11,3°"). */
export function limitText(shown: number, f: LimitFormat): string {
  const n = fixedText(shown, limitDecimals(f), f.decimalComma);
  return f.kind === "angle" ? `${n}°` : `${n} ${lengthUnitInfo(lengthUnitOf(f.settings)).label}`;
}

/** A shown number as the text of the value field: no trailing zeros, the language's separator, a plain minus. */
export function fieldText(shown: number, f: LimitFormat): string {
  const text = String(Number(shown.toFixed(limitDecimals(f))) || 0);
  return f.decimalComma ? text.replace(".", ",") : text;
}

/** What the value field holds (mm or degrees, signed), as far as it reads; null when it does not. */
export type FieldValue = number | null;

/** The answers of one field: the largest value up, and for a field that can go below zero the largest magnitude down. */
export interface LimitAnswers {
  up: MaxResult | null;
  down?: MaxResult | null;
}

/** The step's input is not complete yet (nothing previewed): no search has started. */
const OPEN = null;

/**
 * Too large (or, for a value below zero, too small) for what the geometry allows: the sentence of the message line, or null while the value is
 * allowed or the limit is not known (then the kernel says it when it computes). The comparison is against the exact largest value found; the
 * sentence names it rounded down, as "max." does.
 */
export function limitProblem(t: Translate, value: FieldValue, answers: LimitAnswers, f: LimitFormat): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  const answer = value >= 0 ? answers.up : answers.down;
  if (!answer || answer.state !== "found") return null;
  const magnitude = Math.abs(value);
  if (magnitude <= answer.valid + 1e-9) return null;
  // The typed value as the user typed it (no digits added), the limit with every digit of the precision.
  const typed = typedText(toShownExact(value, f), f);
  if (value >= 0) return t("featureDialog.limit.tooLarge", { value: typed, max: limitText(shownLimit(answer.valid, f), f) });
  return t("featureDialog.limit.tooSmall", { value: typed, min: limitText(-shownLimit(answer.valid, f), f) });
}

/** A typed number with its unit, without trailing zeros ("18 mm", "−8 mm", "12,5°"). */
function typedText(shown: number, f: LimitFormat): string {
  const n = String(shown).replace("-", "−");
  const text = f.decimalComma ? n.replace(".", ",") : n;
  return f.kind === "angle" ? `${text}°` : `${text} ${lengthUnitInfo(lengthUnitOf(f.settings)).label}`;
}

/** The typed value as the user reads it again (the shown unit, without rounding it to a digit the user did not type). */
function toShownExact(value: number, f: LimitFormat): number {
  const shown = toShown(value, f);
  return Number(shown.toFixed(Math.max(limitDecimals(f), 6)));
}

/** The largest magnitude the answer allows as a shown number, or null when there is none to take. */
export function takeable(answer: MaxResult | null | undefined, f: LimitFormat): number | null {
  return answer?.state === "found" ? shownLimit(answer.valid, f) : null;
}

/** The words of the place that sets the limit ("Kante 3 begrenzt"), or null when the answer names none. */
export function placeText(t: Translate, answer: MaxResult | null | undefined): string | null {
  if (!answer || (answer.state !== "found" && answer.state !== "none")) return null;
  const limit = answer.limit;
  if (!limit) return null;
  if (limit.element !== undefined) return t(limit.kind === "face" ? "featureDialog.limit.face" : "featureDialog.limit.edge", { n: limit.element + 1 });
  if (limit.kind) return t(limit.kind === "face" ? "featureDialog.limit.anyFace" : "featureDialog.limit.anyEdge");
  return null;
}

/** A round end for a slider whose value has no limit below the model's size: 1, 2 or 5 times a power of ten, at least `atLeast`. */
export function roundBound(atLeast: number): number {
  const target = Math.max(atLeast, 1);
  const power = 10 ** Math.floor(Math.log10(target));
  for (const m of [1, 2, 5, 10]) if (m * power >= target - 1e-9) return m * power;
  return 10 * power;
}

export interface LimitRowInput {
  id: string;
  testId: string;
  /** The name of the value ("Radius"), for the slider's accessible name. */
  name: string;
  answers: LimitAnswers;
  format: LimitFormat;
  value: FieldValue;
  /** Writes a text into the value field (the slider and the click on "max." / "min."). */
  setText: (text: string) => void;
  /** Without a slider: only the text row (a pair of fields shares one maximum). */
  slider: boolean;
  /** The value can go below zero although no search down has started yet (a draft angle): the room of the line counts "min." from the start. */
  below?: boolean;
  /** False: a search of this value never names an edge or a face (a taper fails on the profile), so no room is kept for one. Default true. */
  places?: boolean;
  /** The place is marked in the view now (the detail stands out); and hovering the detail asks to mark it. */
  hot?: boolean;
  onHover?: (hover: boolean) => void;
  hidden?: boolean;
  collapse?: boolean;
  /** Which of several values above the row it is about ("Seite 2"); see LimitFieldSpec.lead. */
  lead?: string;
}

/** The note and detail of an answer that has no value to take. */
function noteOf(t: Translate, answer: MaxResult | null, f: LimitFormat): { note: string; detail?: string } {
  if (answer === OPEN) return { note: t("featureDialog.limit.open") };
  switch (answer.state) {
    case "calc":
      return { note: t("featureDialog.limit.computing") };
    case "unknown":
      return answer.reason === "time" ? { note: t("featureDialog.limit.unknown"), detail: t("featureDialog.limit.timeLimit") } : { note: t("featureDialog.limit.unknown") };
    case "none":
      return { note: t("featureDialog.limit.unknown"), detail: t("featureDialog.limit.none") };
    case "unbounded":
      return { note: t("featureDialog.limit.unbounded", { bound: limitText(shownLimit(answer.bound, f), f) }) };
    case "found":
      return { note: "" };
  }
}

/** The lines a limit row can show at their longest (see LimitFieldSpec.reserve): the values (up to 10 m) with every place that can limit them (none when `named` is false), and every note. A longer line still wraps. */
export function lineReserve(t: Translate, f: LimitFormat, below: boolean, lead?: string, named = true): LimitLineTexts[] {
  const front = lead !== undefined ? { lead } : {};
  const widest = f.kind === "angle" ? 88.888888 : toShown(8888.888888, f);
  const values: LimitLineTexts = {
    ...front,
    ...(below ? { min: t("featureDialog.limit.min", { value: limitText(-widest, f) }) } : {}),
    max: t("featureDialog.limit.max", { value: limitText(widest, f) }),
  };
  const places = [t("featureDialog.limit.edge", { n: 88 }), t("featureDialog.limit.face", { n: 88 }), t("featureDialog.limit.anyEdge"), t("featureDialog.limit.anyFace")];
  const unknown = t("featureDialog.limit.unknown");
  return [
    ...(named ? places.map((detail) => ({ ...values, detail })) : [values]),
    { ...front, note: t("featureDialog.limit.computing") },
    { ...front, note: t("featureDialog.limit.open") },
    { ...front, note: unknown, detail: t("featureDialog.limit.timeLimit") },
    { ...front, note: unknown, detail: t("featureDialog.limit.none") },
    { ...front, note: t("featureDialog.limit.unbounded", { bound: limitText(widest, f) }) },
  ];
}

/**
 * The `limit` row of a value field. A field that can go below zero (an offset) has both ends; its slider runs from the smallest to the largest
 * value. Where an end has no limit, the slider ends at a round bound (roundBound) without the warning stop.
 */
export function limitRow(t: Translate, input: LimitRowInput): LimitFieldSpec {
  const { answers, format: f, value } = input;
  const two = answers.down !== undefined;
  const up = answers.up;
  const down = answers.down ?? null;
  const max = takeable(up, f);
  const min = two ? takeable(down, f) : null;
  const shownValue = value === null ? 0 : toShown(value, f);
  const step = 10 ** -limitDecimals(f);
  const take = (n: number) => () => input.setText(fieldText(n, f));

  const spec: LimitFieldSpec = { type: "limit", id: input.id, label: "", testId: input.testId };
  if (input.hidden !== undefined) spec.hidden = input.hidden;
  if (input.collapse !== undefined) spec.collapse = input.collapse;
  if (input.lead !== undefined) spec.lead = input.lead;
  spec.reserve = lineReserve(t, f, two || input.below === true, input.lead, input.places !== false);
  if (max !== null) spec.max = { text: t("featureDialog.limit.max", { value: limitText(max, f) }), tip: t("featureDialog.limit.maxTip", { value: limitText(max, f) }), onTake: take(max) };
  if (min !== null) spec.min = { text: t("featureDialog.limit.min", { value: limitText(-min, f) }), tip: t("featureDialog.limit.minTip", { value: limitText(-min, f) }), onTake: take(-min) };

  // The words in place of the values: of the end that has none (both ends: the upper one speaks for the field while neither is known).
  if (max === null && min === null) {
    const words = noteOf(t, two && up?.state === "found" ? down : up, f);
    spec.note = words.note;
    if (words.detail !== undefined) spec.detail = words.detail;
  } else {
    const place = placeText(t, value !== null && value < 0 ? down : up) ?? placeText(t, up) ?? placeText(t, down);
    if (place !== null) {
      spec.detail = place;
      if (input.onHover) spec.onDetailHover = input.onHover;
      if (input.hot) spec.detailHot = true;
    }
  }

  if (input.slider) {
    // The ends: a limit found is the end with its stop; an end without one (none found below the model's size) a round bound.
    // The round bound comes from the size of the model (the bound the engine searched up to), not from the value, so it stays put while the knob moves.
    const upEnd = max ?? (up?.state === "unbounded" ? roundBound(toShown(up.bound, f)) : null);
    const downEnd = two ? (min ?? (down?.state === "unbounded" ? roundBound(toShown(down.bound, f)) : null)) : 0;
    const known = upEnd !== null && downEnd !== null && upEnd > -downEnd;
    const lo = two ? -(downEnd ?? 0) : 0;
    const slider: LimitSlider = {
      value: known ? Math.min(upEnd, Math.max(lo, shownValue)) : 0,
      min: lo,
      max: upEnd ?? 0,
      step,
      ariaLabel: t("featureDialog.limit.slider", { name: input.name }),
      valueText: limitText(Number(shownValue.toFixed(limitDecimals(f))), f),
      onChange: (n: number) => {
        // No step of these takes 0 (a radius, a wall, a distance, an angle of 0 makes nothing): the left end of a one-way slider writes the smallest
        // shown value, and a two-way slider passes 0 by without writing it.
        if (n === 0 && two) return;
        input.setText(fieldText(n === upEnd && max !== null ? max : Math.max(n, two ? -Infinity : step), f));
      },
      maxStop: max !== null,
    };
    if (!known) slider.disabled = true;
    spec.slider = slider;
  }
  return spec;
}

/**
 * A slider for a value that has no maximum the engine searches (the diameter of a hole): from `min` to a round bound of four times `start` (the
 * value the dialog opened with), or of the value when it was typed above that. The end does not follow the knob, so it stays put while it moves.
 */
export function boundSlider(t: Translate, input: { name: string; value: FieldValue; format: LimitFormat; setText: (text: string) => void; min: number; start: number }): LimitSlider {
  const f = input.format;
  const shown = input.value === null ? 0 : toShown(input.value, f);
  const max = Math.max(roundBound(toShown(input.start, f) * 4), roundBound(shown));
  const min = toShown(input.min, f);
  return {
    value: Math.min(max, Math.max(min, shown)),
    min,
    max,
    step: 10 ** -limitDecimals(f),
    ariaLabel: t("featureDialog.limit.slider", { name: input.name }),
    valueText: limitText(Number(shown.toFixed(limitDecimals(f))), f),
    // A diameter of 0 makes no hole: the left end writes the smallest shown value.
    onChange: (n: number) => input.setText(fieldText(Math.max(n, 10 ** -limitDecimals(f)), f)),
    maxStop: false,
  };
}

/** How close a search gets (mm or degrees): a quarter of the last shown digit, so the number rounded down is at most one digit below the true limit. */
export function limitTolerance(f: LimitFormat): number {
  const digit = 10 ** -limitDecimals(f) / toShown(1, f);
  return Math.min(10, Math.max(1e-6, digit / 4));
}

/**
 * The sentences of the check while typing at their longest, for the room of the message line (FeatureDialog `messageReserve`): long numbers in
 * both kinds, so no value the user types makes the line taller than its room. `sets`: with the prefix of a set. `names`: with the name of the field in
 * front (a step with several numbers that are checked, see namedProblem), also behind the prefix of a set.
 */
export function limitReserve(t: Translate, kinds: readonly LimitKind[], below: boolean, sets = false, names: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const kind of kinds) {
    const value = kind === "angle" ? "179,999999°" : "99999,999999 mm";
    const limit = kind === "angle" ? "179,99°" : "99999,99 mm";
    out.push(t("featureDialog.limit.tooLarge", { value, max: limit }));
    if (below) out.push(t("featureDialog.limit.tooSmall", { value: `−${value}`, min: `−${limit}` }));
  }
  const named = [...out, ...names.flatMap((name) => out.map((text) => namedProblem(name, text)))];
  return sets ? [...named, ...named.map((text) => t("featureDialog.limit.inSet", { n: 99, text }))] : named;
}

/** The sentence of the check with the name of the field in front ("Abstand 2: Zu groß: …"), for a step that checks several numbers. */
export function namedProblem(name: string, text: string): string {
  return `${name}: ${text}`;
}

/** What a dialog needs for the limit row of one field: the answers of its searches, the value the field reads to, and the mark's state (use-limit-ui.tsx). */
export interface FieldLimit {
  answers: LimitAnswers;
  value: FieldValue;
  hot: boolean;
  onHover: (hover: boolean) => void;
}
