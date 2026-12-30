// What a dimension says about its accuracy: the deviations that hold for it, the words on the sheet, and the case that rounding the printed number moves the real size out
// of what is allowed. The printed number is the nominal size; deviations count from it, and a fit takes its values at it. The values are only those the user gave or
// those of the class the user chose; nothing is proposed or changed. Lengths in mm, angles in degrees. Pure functions.
import { lengthDecimalsOf, lengthUnitInfo, lengthUnitOf, mmToUnit, unitToMm } from "../document/units.ts";
import type { DocumentSettings, DrawingDimension, DrawingTolerance } from "../document/types.ts";
import { limitsOf, type ClassRefusal } from "./iso286.ts";
import { angleOf, dimensionFrame, roundNoise, sheetNumber } from "./text.ts";
import type { DimensionWords } from "./types.ts";

/** How numbers are written: the unit and decimals of the document, and the decimal mark of the language. */
export interface DimensionFormat {
  readonly settings: DocumentSettings;
  readonly decimalComma: boolean;
}

export type TolerancedDimension = Pick<DrawingDimension, "kind" | "more" | "before" | "after" | "bracket" | "decimals" | "exact" | "tolerance">;

export type ToleranceReading =
  /** `upper` and `lower` from the nominal size, in mm, for an angle in degrees. */
  | { readonly state: "ok"; readonly upper: number; readonly lower: number; readonly show: DrawingTolerance["kind"] }
  /** A fit without values: the class stays on the sheet, the deviations are missing. */
  | { readonly state: ClassRefusal; readonly show: "fit"; readonly code: string };

export interface ToleranceHint {
  /** The size as it is printed, and as the model has it. */
  readonly nominal: number;
  readonly value: number;
  /** The least number of decimals with which the hint would go away; absent when no number up to 6 does that. */
  readonly decimals?: number;
}

/** The most decimals a number or a tolerance is written with, in mm; larger units get more, so that no less of a millimetre is said. */
const MOST_DECIMALS = 6;
/** How far the model may be off the printed size before it counts: rounding noise, and what nobody would call another size. */
const NOISE = 1e-6;
const OFF_SIZE = 0.001;

const unitDecimals = (settings: DocumentSettings): number => MOST_DECIMALS + Math.max(0, Math.floor(Math.log10(lengthUnitInfo(lengthUnitOf(settings)).mmPerUnit)));

/** A number without trailing zeros and without exponent. One that is not 0 never comes out as 0. */
function plain(n: number, most: number): string {
  let text = n.toFixed(most);
  if (Number(text) === 0 && n !== 0) text = n.toFixed(Math.min(100, 1 - Math.floor(Math.log10(Math.abs(n)))));
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

const decimalsIn = (text: string): number => text.split(".")[1]?.length ?? 0;

/** Numbers that stand on top of each other have the same number of decimals; 0 stays "0". */
function paired(a: number, b: number, most: number): [string, string] {
  const texts = [plain(a, most), plain(b, most)] as const;
  const places = Math.max(decimalsIn(texts[0]), decimalsIn(texts[1]));
  const pad = (t: string) => (Number(t) === 0 ? "0" : places > decimalsIn(t) ? `${t}${t.includes(".") ? "" : "."}${"0".repeat(places - decimalsIn(t))}` : t);
  return [pad(texts[0]), pad(texts[1])];
}

/** A length in the unit of the document, or degrees as they are, as the numbers of a tolerance are written. */
function writer(d: TolerancedDimension, format: DimensionFormat) {
  const angle = d.kind === "angle";
  const most = angle ? MOST_DECIMALS : unitDecimals(format.settings);
  // Not rounded to a millionth like a measured value: a tolerance the user gave stays as small as it is.
  const inUnit = (v: number) => (angle ? v : mmToUnit(v, lengthUnitOf(format.settings)));
  const degree = angle ? "°" : "";
  const marked = (t: string) => `${format.decimalComma ? t.replace(".", ",") : t}${degree}`;
  const signed = (t: string, v: number) => (Number(t) === 0 ? marked("0") : `${v > 0 ? "+" : "−"}${marked(t.replace("-", ""))}`);
  return {
    /** The value of a ± without its sign. */
    size: (v: number): string => marked(plain(Math.abs(inUnit(v)), most)),
    deviations(upper: number, lower: number): { upper: string; lower: string } {
      const [a, b] = paired(inUnit(upper), inUnit(lower), most);
      return { upper: signed(a, upper), lower: signed(b, lower) };
    },
    limits(upper: number, lower: number): { upper: string; lower: string } {
      const [a, b] = paired(inUnit(upper), inUnit(lower), most);
      const limit = (t: string) => marked(t.replace("-", "−"));
      return { upper: limit(a), lower: limit(b) };
    },
  };
}

/** A tolerance without its sign as the sheet writes it: in the unit of the document and with so many decimals that it says no other value. `mm`: in mm. */
export const toleranceSize = (mm: number, format: DimensionFormat): string => writer({ kind: "distance" }, format).size(mm);

/** How many decimals the number of this dimension is rounded to. An angle has at most two on a sheet unless the dimension says more. */
const decimalsOf = (d: TolerancedDimension, settings: DocumentSettings): number => d.decimals ?? (d.kind === "angle" ? 2 : lengthDecimalsOf(settings));

function nominalWith(d: TolerancedDimension, value: number, settings: DocumentSettings, decimals: number): number {
  if (d.kind === "angle") return Number(roundNoise(value).toFixed(decimals)) + 0;
  const unit = lengthUnitOf(settings);
  return unitToMm(Number(mmToUnit(roundNoise(value), unit).toFixed(decimals)), unit) + 0;
}

/** The size as it is printed, in mm or degrees: the nominal size of the tolerance. */
export const printedNominal = (d: TolerancedDimension, value: number, { settings }: DimensionFormat): number =>
  nominalWith(d, value, settings, decimalsOf(d, settings));

function readingAt(t: DrawingTolerance, nominal: number): ToleranceReading {
  if (t.kind === "even") return { state: "ok", upper: t.value, lower: -t.value + 0, show: t.kind };
  if (t.kind !== "fit") return { state: "ok", upper: t.upper, lower: t.lower, show: t.kind };
  const limits = limitsOf(t.code, nominal);
  if (limits.state !== "ok") return { state: limits.state, show: "fit", code: t.code };
  // Deviations are tabled in µm.
  return { state: "ok", upper: limits.upper / 1000, lower: limits.lower / 1000, show: "fit" };
}

/** The deviations that hold for a dimension at its value; undefined when it has no tolerance of its own. */
export const toleranceOf = (d: TolerancedDimension, value: number, format: DimensionFormat): ToleranceReading | undefined =>
  d.tolerance && readingAt(d.tolerance, printedNominal(d, value, format));

/** The measured number alone as the sheet writes it for this dimension, without a sign or a unit. */
export function printedNumber(d: Pick<TolerancedDimension, "kind" | "decimals">, value: number, { settings, decimalComma }: DimensionFormat): string {
  const own = d.decimals === undefined ? settings : { ...settings, lengthDecimals: d.decimals };
  if (d.kind !== "angle") return sheetNumber(value, own, decimalComma);
  const exact = roundNoise(value);
  if (d.decimals === undefined) return angleOf(exact, (mm) => sheetNumber(mm, own, decimalComma));
  const text = String(Number(exact.toFixed(d.decimals)));
  return decimalComma ? text.replace(".", ",") : text;
}

/** An accepted value is stored to the millionth; that rounding and the noise of the calculation on top of it are no change. */
const ACCEPTED_NOISE = 5.1e-7;

/**
 * Whether two measured values are the same for whoever reads the sheet: they lie no further apart than `from`, and where it is known how they are `printed`, the same
 * number stands there. A value that lies on the border between two printed numbers does not change by noise alone.
 */
export function sameNumber(was: number, now: number, from: number, printed?: (value: number) => string): boolean {
  const off = Math.abs(now - was);
  return off <= ACCEPTED_NOISE || (off <= from + 1e-9 && (!printed || printed(roundNoise(was)) === printed(roundNoise(now))));
}

/**
 * What the number of a dimension says with its tolerance, its decimals and its frame. `suffix`: what stands behind all of it, such as the depth of a hole; it is
 * outside brackets and frame. Without tolerance, decimals and frame this is dimensionText with the suffix.
 */
export function dimensionWords(d: TolerancedDimension, value: number, format: DimensionFormat, suffix = ""): DimensionWords {
  const { lead, sign, after } = dimensionFrame(d);
  const head = `${lead}${sign}${printedNumber(d, value, format)}${d.kind === "angle" ? "°" : ""}`;
  const behind = `${after}${suffix}`;
  if (d.exact) return { text: head, framed: true, ...(behind ? { tail: behind } : {}) };
  const t = d.tolerance;
  if (!t) return { text: `${d.bracket ? `(${head}${after})` : `${head}${after}`}${suffix}` };

  const nominal = printedNominal(d, value, format);
  const reading = readingAt(t, nominal);
  const code = t.kind === "fit" ? `${head} ${t.code}` : head;
  if (reading.state !== "ok") return { text: `${code}${behind}` };
  if (t.kind === "fit" && t.show === "code") return { text: `${code}${behind}` };
  const write = writer(d, format);
  const { upper, lower } = reading;
  if (t.kind === "limits") {
    // Each line is a size of its own and carries the sign of its kind; the thickness keeps its "t = " in front.
    const mark = d.kind === "thickness" ? "" : sign;
    const sizes = write.limits(nominal + upper, nominal + lower);
    const front = `${lead}${d.kind === "thickness" ? sign : ""}`;
    return { text: front, stack: { upper: `${mark}${sizes.upper}`, lower: `${mark}${sizes.lower}` }, ...(behind ? { tail: behind } : {}) };
  }
  const withCode = t.kind === "fit" && t.show === "both";
  const start = withCode ? code : head;
  if (upper === -lower && upper !== 0) {
    const even = `±${write.size(upper)}`;
    return { text: `${start} ${withCode ? `(${even})` : even}${behind}` };
  }
  const stack = write.deviations(upper, lower);
  return withCode ? { text: `${start} (`, stack, tail: `)${behind}` } : { text: start, stack, ...(behind ? { tail: behind } : {}) };
}

/** Whether the printed number puts the real size outside of what the tolerance allows. */
function misleads(t: DrawingTolerance, value: number, nominal: number): boolean {
  const reading = readingAt(t, nominal);
  if (reading.state !== "ok") return false;
  const off = value - nominal;
  // A fit takes its values at the printed size, so that size has to be the one of the model.
  if (t.kind === "fit") return Math.abs(off) > OFF_SIZE + NOISE;
  const { upper, lower } = reading;
  // Where the printed size itself is not allowed (both deviations on one side), a model drawn at that size is as intended.
  const slack = lower <= 0 && upper >= 0 ? NOISE : OFF_SIZE + NOISE;
  return Math.abs(off) > slack && (off < lower - 1e-9 || off > upper + 1e-9);
}

/** Undefined: no tolerance, or the printed number does not mislead. It only informs; nothing is changed and nothing is blocked. */
export function toleranceHint(d: TolerancedDimension, value: number, format: DimensionFormat): ToleranceHint | undefined {
  const t = d.tolerance;
  if (!t) return undefined;
  const now = decimalsOf(d, format.settings);
  const nominal = nominalWith(d, value, format.settings, now);
  if (!misleads(t, value, nominal)) return undefined;
  for (let decimals = now + 1; decimals <= MOST_DECIMALS; decimals++) {
    if (!misleads(t, value, nominalWith(d, value, format.settings, decimals))) return { nominal, value, decimals };
  }
  return { nominal, value };
}
