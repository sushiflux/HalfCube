// What the card at a dimension works with: the fields of each kind of tolerance as they are typed, what they amount to, the classes a list offers and where the
// card stands. A value that does not read, or breaks a rule, is never turned into a tolerance. Lengths in mm, angles in degrees. Pure functions.
import { lengthDecimalsOf, lengthUnitInfo, lengthUnitOf, mmToUnit, unitToMm } from "../../../../document/units.ts";
import type { DrawingDimension, DrawingTolerance } from "../../../../document/types.ts";
import { LISTED_FITS, fitOf } from "../../../../drawing/fits.ts";
import { limitsOf, parseClass } from "../../../../drawing/iso286.ts";
import { sheetNumber } from "../../../../drawing/text.ts";
import { printedNominal, type DimensionFormat } from "../../../../drawing/tolerance.ts";
import type { SceneBox } from "../../../../drawing/types.ts";
import type { SheetPlacement, Size } from "../sheet-view.ts";

export type Kind = "none" | DrawingTolerance["kind"];
export type FieldName = "value" | "upper" | "lower" | "max" | "min";
export type FitShow = "code" | "deviations" | "both";

/** The fields as they stand. `value`: of ±; `upper`, `lower`: the deviations; `max`, `min`: the two sizes. */
export interface Draft extends Readonly<Record<FieldName, string>> {
  readonly kind: Kind;
  readonly code: string;
  readonly partner: string;
  readonly show: FitShow;
}

export type Issue = "number" | "positive" | "order" | "limitsOrder" | "range";

export type Checked =
  | { readonly state: "ok"; readonly tolerance: DrawingTolerance | null }
  /** A field is still empty: nothing to say yet and nothing to send. */
  | { readonly state: "incomplete" }
  | { readonly state: "error"; readonly field: FieldName; readonly issue: Issue };

type Dimension = Pick<DrawingDimension, "kind" | "more" | "before" | "after" | "bracket" | "decimals" | "exact" | "tolerance">;

/** What the rules of one dimension are: its nominal size as printed, and how its numbers are written. */
export interface Measure {
  readonly angle: boolean;
  readonly nominal: number;
  readonly format: DimensionFormat;
}

export const MOST_DEVIATION = 1000;
export const MOST_DEGREES = 360;
export const LEAST_EVEN = 1e-6;

export const takesFit = (kind: DrawingDimension["kind"]): boolean => kind === "distance" || kind === "thickness" || kind === "diameter";

export const measureFor = (d: Dimension, value: number, format: DimensionFormat): Measure => ({ angle: d.kind === "angle", nominal: printedNominal(d, value, format), format });

export const unitOf = (m: Measure): string => (m.angle ? "°" : lengthUnitInfo(lengthUnitOf(m.format.settings)).label);

const round9 = (n: number): number => Math.round(n * 1e9) / 1e9 + 0;

/** A number as a field shows it: in the unit of the document, without trailing zeros. */
export function fieldText(mm: number, m: Measure): string {
  const n = m.angle ? mm : mmToUnit(mm, lengthUnitOf(m.format.settings));
  let text = n.toFixed(9);
  text = text.includes(".") ? text.replace(/\.?0+$/, "") : text;
  if (text === "-0") text = "0";
  return m.format.decimalComma ? text.replace(".", ",") : text;
}

/** A measured size with so many decimals, as the sheet writes it. */
export function sizeText(mm: number, m: Measure, decimals?: number): string {
  if (m.angle) {
    const text = String(Number(mm.toFixed(decimals ?? 2)));
    return m.format.decimalComma ? text.replace(".", ",") : text;
  }
  const settings = { ...m.format.settings, lengthDecimals: decimals ?? lengthDecimalsOf(m.format.settings) };
  return sheetNumber(mm, settings, m.format.decimalComma);
}

/** A deviation with its sign, 0 without one. */
export function signedText(mm: number, m: Measure): string {
  const text = fieldText(Math.abs(mm), m);
  return text === "0" ? "0" : `${mm > 0 ? "+" : "−"}${text}`;
}

/** The two deviations of a listed class, written with the same number of decimals like the tables: in mm at least to the thousandth, 0 without any. */
export function classTexts(upper: number, lower: number, m: Measure): readonly [string, string] {
  const texts = [signedText(upper, m), signedText(lower, m)] as const;
  const mark = m.format.decimalComma ? "," : ".";
  const places = (t: string) => t.split(mark)[1]?.length ?? 0;
  const least = lengthUnitOf(m.format.settings) === "mm" ? 3 : 0;
  const most = Math.max(least, places(texts[0]), places(texts[1]));
  const pad = (t: string) => (t === "0" || most === 0 ? t : `${t}${places(t) ? "" : mark}${"0".repeat(most - places(t))}`);
  return [pad(texts[0]), pad(texts[1])];
}

/** The number typed in a field, in the unit it is shown in; null: it is none. Comma and point both read, the minus of print too. */
export function readNumber(text: string): number | null {
  const plain = text.trim().replace("−", "-").replace(",", ".");
  return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(plain) ? Number(plain) : null;
}

const EMPTY: Draft = { kind: "none", value: "", upper: "", lower: "", max: "", min: "", code: "", partner: "", show: "both" };

/** The fields of the two sizes and of the two deviations that say the same. */
function sides(upper: number, lower: number, m: Measure): Pick<Draft, "upper" | "lower" | "max" | "min"> {
  return { upper: fieldText(upper, m), lower: fieldText(lower, m), max: fieldText(round9(m.nominal + upper), m), min: fieldText(round9(m.nominal + lower), m) };
}

export function draftOf(d: Dimension, m: Measure): Draft {
  const t = d.tolerance;
  if (!t) return EMPTY;
  if (t.kind === "even") return { ...EMPTY, kind: t.kind, value: fieldText(t.value, m), ...sides(t.value, -t.value, m) };
  if (t.kind === "fit") return { ...EMPTY, kind: t.kind, code: t.code, show: t.show, partner: t.partner ?? "" };
  return { ...EMPTY, kind: t.kind, ...sides(t.upper, t.lower, m), ...(t.upper === -t.lower && t.upper > 0 ? { value: fieldText(t.upper, m) } : {}) };
}

/** A length or angle typed by the user, in mm or degrees. */
function typed(text: string, m: Measure): number | null {
  const n = readNumber(text);
  return n === null ? null : m.angle ? n : unitToMm(n, lengthUnitOf(m.format.settings));
}

const inRange = (deviation: number, m: Measure): boolean => Math.abs(deviation) <= (m.angle ? MOST_DEGREES : MOST_DEVIATION);

export function checkDraft(draft: Draft, m: Measure): Checked {
  if (draft.kind === "none") return { state: "ok", tolerance: null };
  if (draft.kind === "fit") {
    if (!draft.code) return { state: "incomplete" };
    return { state: "ok", tolerance: { kind: "fit", code: draft.code, show: draft.show, ...(draft.partner ? { partner: draft.partner } : {}) } };
  }
  if (draft.kind === "even") {
    if (draft.value.trim() === "") return { state: "incomplete" };
    const value = typed(draft.value, m);
    if (value === null) return { state: "error", field: "value", issue: "number" };
    if (!(value >= LEAST_EVEN)) return { state: "error", field: "value", issue: "positive" };
    return inRange(value, m) ? { state: "ok", tolerance: { kind: "even", value } } : { state: "error", field: "value", issue: "range" };
  }
  const limits = draft.kind === "limits";
  const names: readonly [FieldName, FieldName] = limits ? ["max", "min"] : ["upper", "lower"];
  const values: number[] = [];
  let empty = false;
  for (const name of names) {
    if (draft[name].trim() === "") {
      empty = true;
      continue;
    }
    const n = typed(draft[name], m);
    if (n === null) return { state: "error", field: name, issue: "number" };
    const deviation = limits ? round9(n - m.nominal) : n + 0;
    if (!inRange(deviation, m)) return { state: "error", field: name, issue: "range" };
    values.push(deviation);
  }
  if (empty) return { state: "incomplete" };
  const [upper, lower] = values as [number, number];
  if (upper < lower) return { state: "error", field: names[1], issue: limits ? "limitsOrder" : "order" };
  return { state: "ok", tolerance: { kind: draft.kind, upper, lower } };
}

/** Another kind keeps what the user gave: ± becomes the two deviations and back, the deviations become the two sizes. Nothing is made up. */
export function switchKind(draft: Draft, kind: Kind, m: Measure): Draft {
  if (kind === draft.kind) return draft;
  const now = checkDraft(draft, m);
  const t = now.state === "ok" ? now.tolerance : null;
  if (!t || t.kind === "fit") return { ...draft, kind };
  const [upper, lower] = t.kind === "even" ? [t.value, -t.value] : [t.upper, t.lower];
  return { ...draft, kind, ...sides(upper, lower, m), value: upper === -lower && upper > 0 ? fieldText(upper, m) : "" };
}

export function sameTolerance(a: DrawingTolerance | null | undefined, b: DrawingTolerance | null | undefined): boolean {
  if (!a || !b) return !a === !b;
  if (a.kind !== b.kind) return false;
  if (a.kind === "even") return a.value === (b as typeof a).value;
  if (a.kind === "fit") {
    const o = b as typeof a;
    return a.code === o.code && a.show === o.show && (a.partner ?? "") === (o.partner ?? "");
  }
  const o = b as typeof a;
  return a.upper === o.upper && a.lower === o.lower;
}

// ------------------------------------------------------------------------------------------------ classes

export type ClassIssue = "form" | "unknownClass" | "tooLarge" | "notForSize" | "partnerKind";

/** Why a typed class is not taken; null: it can be. `against`: the class of this part when the other part is typed. */
export function classIssue(code: string, nominal: number, against?: string): ClassIssue | null {
  const own = parseClass(code);
  if (!own) return "form";
  if (against !== undefined && parseClass(against)?.hole === own.hole) return "partnerKind";
  const limits = limitsOf(code, nominal);
  return limits.state === "ok" ? null : limits.state;
}

export const isHole = (code: string): boolean => parseClass(code)?.hole ?? false;

/** Where the class puts the size, seen from the printed number. */
export type Zone = "atLeast" | "above" | "around" | "atMost" | "below";
const ZONES: readonly Zone[] = ["atLeast", "above", "around", "atMost", "below"];

export interface ListedClass {
  readonly code: string;
  /** mm. */
  readonly upper: number;
  readonly lower: number;
}

/** The classes in common use for a hole or a shaft that have values at this size, by what they do there. */
export function classGroups(hole: boolean, nominal: number): { readonly zone: Zone; readonly classes: readonly ListedClass[] }[] {
  const codes = [...new Set([...LISTED_FITS.basisHole, ...LISTED_FITS.basisShaft].map((pair) => pair[hole ? 0 : 1]))];
  const found = codes.flatMap((code) => {
    const limits = limitsOf(code, nominal);
    return limits.state === "ok" ? [{ code, upper: limits.upper / 1000, lower: limits.lower / 1000 }] : [];
  });
  const zoneOf = (c: ListedClass): Zone => (c.lower === 0 ? "atLeast" : c.lower > 0 ? "above" : c.upper === 0 ? "atMost" : c.upper < 0 ? "below" : "around");
  // Holes and shafts read in the order of the alphabet of their letters, then by grade.
  const order = (c: ListedClass) => `${parseClass(c.code)!.letters.padEnd(2)}${String(parseClass(c.code)!.grade).padStart(2, "0")}`;
  return ZONES.flatMap((zone) => {
    const classes = found.filter((c) => zoneOf(c) === zone).sort((a, b) => order(a).localeCompare(order(b)));
    return classes.length ? [{ zone, classes }] : [];
  });
}

export type FitWords =
  | { readonly kind: "clearance"; readonly from: number; readonly to: number }
  | { readonly kind: "interference"; readonly from: number; readonly to: number }
  | { readonly kind: "transition"; readonly play: number; readonly tight: number };

/** How this class and the one of the other part fit, in positive numbers of mm; null: no answer for these two. */
export function fitFacts(code: string, partner: string, nominal: number): FitWords | null {
  const fit = fitOf(code, partner, nominal);
  if (!fit || fit.state !== "ok") return null;
  const { minClearance: min, maxClearance: max } = fit;
  if (fit.kind === "clearance") return { kind: fit.kind, from: min, to: max };
  if (fit.kind === "interference") return { kind: fit.kind, from: -max + 0, to: -min };
  return { kind: fit.kind, play: max, tight: -min };
}

// ------------------------------------------------------------------------------------------------ the place of the card

const GAP = 14;
const MARGIN = 8;
/** Under this distance from the upper edge nothing is put: the messages are there. */
const TOP_ROOM = 44;

/** Below the chosen dimension, else above it, else beside it; never on top of it where the table has room. */
export function placeCard(box: SceneBox, place: SheetPlacement, size: Size, card: Size): { left: number; top: number } {
  const x = place.x + box.x * place.k, y = place.y + box.y * place.k;
  const w = box.width * place.k, h = box.height * place.k;
  const within = (value: number, most: number) => Math.min(Math.max(value, MARGIN), Math.max(MARGIN, most));
  const centred = within(x + w / 2 - card.width / 2, size.width - card.width - MARGIN);
  const below = y + h + GAP;
  if (below + card.height + MARGIN <= size.height) return { left: centred, top: Math.max(below, MARGIN) };
  const above = y - GAP - card.height;
  if (above >= TOP_ROOM) return { left: centred, top: above };
  const top = within(y + h / 2 - card.height / 2, size.height - card.height - MARGIN);
  const right = x + w + GAP;
  if (right + card.width + MARGIN <= size.width) return { left: right, top };
  return { left: within(x - GAP - card.width, size.width - card.width - MARGIN), top };
}
