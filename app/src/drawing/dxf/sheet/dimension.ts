// What a program needs of a dimension besides its picture: the points it measures between, the style that makes its own number the true one, and a text that stays bound
// to that number wherever the two say the same. Pure functions; the points are in mm of paper, y up.
import type { FlatPoint } from "../../curves.ts";
import { DIAMETER } from "../../text.ts";
import type { MeasureGeometry, SceneMeasure } from "../../types.ts";
import { positive, TURN } from "../shapes.ts";
import { MOST_CHARS, richText } from "./text.ts";

/** What sets one dimension style apart from another. */
export interface StyleValues {
  /** mm of the model per mm of paper, in the unit of the numbers. */
  readonly lengthFactor: number;
  readonly angular: boolean;
  readonly decimals: number;
  readonly comma: boolean;
  /** `shown`: as two numbers behind the measured one, as limits instead of it, or not at all. */
  readonly tolerance?: { readonly upper: number; readonly lower: number; readonly shown: "deviations" | "limits" | "no"; readonly decimals: number };
  readonly framed: boolean;
}

/** How the numbers of the sheet are written: how many mm their unit has, and whether their decimal mark is a comma. */
export interface Numbers {
  readonly unitMm: number;
  readonly comma: boolean;
}

export interface DimensionData {
  readonly geometry: MeasureGeometry;
  /** The true value: a length in the unit of the numbers, an angle in degrees. */
  readonly value: number;
  readonly style: StyleValues;
  /** With <> for the number the other program measures, or all of it as it stands on the sheet. */
  readonly text: string;
}

const NUMBER = /\d+(?:[.,]\d+)?/g;
/** "4× " before the number of a feature that is there several times. */
const COUNT = /^\(?\d+× /;

/** A number of the sheet without the signs around it: "⌀25,1", "−0,02", "+1°". */
const parsed = (text: string): number => Number(text.replace(/[\s⌀R°+]/g, "").replace("\u2212", "-").replace(",", "."));
const decimalsIn = (text: string): number => /[.,](\d+)/.exec(text)?.[1]?.length ?? 0;
/** Whether a printed number is the rounded value. */
const says = (text: string, value: number): boolean => Math.abs(parsed(text) - value) <= 0.5 * 10 ** -decimalsIn(text) + 1e-6;

const angleAt = (apex: FlatPoint, p: FlatPoint): number => Math.atan2(p.y - apex.y, p.x - apex.x);

/** The angle in degrees another program measures: the one the arc lies in. */
function sweepOf(g: Extract<MeasureGeometry, { kind: "angle" }>): number {
  const from = angleAt(g.apex, g.a), sweep = positive(angleAt(g.apex, g.b) - from);
  return ((positive(angleAt(g.apex, g.arc) - from) <= sweep ? sweep : TURN - sweep) * 180) / Math.PI;
}

/** The legs may be given by points on the other side of the crossing: turned so that they enclose the angle that is meant. */
function facing(g: Extract<MeasureGeometry, { kind: "angle" }>, value: number): MeasureGeometry {
  const over = (p: FlatPoint): FlatPoint => ({ x: 2 * g.apex.x - p.x, y: 2 * g.apex.y - p.y });
  const ways = [g, { ...g, a: over(g.a) }, { ...g, b: over(g.b) }, { ...g, a: over(g.a), b: over(g.b) }];
  return ways.reduce((best, way) => (Math.abs(sweepOf(way) - value) < Math.abs(sweepOf(best) - value) - 1e-6 ? way : best));
}

/** What the points say, in the unit of the numbers. */
function measured(g: MeasureGeometry, factor: number): number {
  if (g.kind === "angle") return sweepOf(g);
  if (g.kind === "round") return (g.of === "diameter" ? 2 : 1) * g.radius * factor;
  return Math.abs((g.b.x - g.a.x) * g.direction.x + (g.b.y - g.a.y) * g.direction.y) * factor;
}

type Shown = NonNullable<StyleValues["tolerance"]>["shown"];

interface Bound {
  readonly text: string;
  readonly decimals: number;
  readonly shown: Shown;
}

/** The text with <> in the place of the number, where the other program then writes exactly what stands on the sheet. Undefined: it would write something else. */
function boundText(measure: SceneMeasure, value: number, own: number, unitMm: number, missing: Set<string>): Bound | undefined {
  const { words, geometry, tolerance } = measure;
  if (measure.shortened) return undefined;
  const lengths = geometry.kind === "angle" ? 1 : unitMm;
  const upper = (tolerance?.upper ?? 0) / lengths, lower = (tolerance?.lower ?? 0) / lengths;
  const sign = geometry.kind !== "round" ? "" : geometry.of === "diameter" ? DIAMETER : "R";
  let before: string, after: string, number: string;
  let shown: Shown = "no";
  if (tolerance?.show === "limits") {
    // The two limits stand for the number itself.
    if (!words.stack || !says(words.stack.upper, value + upper) || !says(words.stack.lower, value + lower)) return undefined;
    if (!says(words.stack.upper, own + upper) || !says(words.stack.lower, own + lower)) return undefined;
    // Each of the two carries the sign of its kind, which stands in front of both then.
    [before, after, number] = [words.text + (/^[⌀R]/.exec(words.stack.upper)?.[0] ?? ""), "", words.stack.upper];
    shown = "limits";
  } else {
    const skip = COUNT.exec(words.text)?.[0].length ?? 0;
    const found = [...words.text.slice(skip).matchAll(NUMBER)].find(([n]) => says(n, value));
    if (!found || !says(found[0], own)) return undefined;
    number = found[0];
    before = words.text.slice(0, skip + found.index);
    after = words.text.slice(skip + found.index + number.length);
  }
  // These signs the other program writes itself.
  if (!before.endsWith(sign)) return undefined;
  if (sign) before = before.slice(0, -1);
  if (geometry.kind === "angle" && shown !== "limits") {
    if (!after.startsWith("°")) return undefined;
    after = after.slice(1);
  }
  if (tolerance && shown !== "limits") {
    const even = /^\s*±\s*(\d+(?:[.,]\d+)?°?)/.exec(after);
    if (words.stack) {
      // The deviations follow the number at once; a word in between would change its place.
      if (after || !says(words.stack.upper, upper) || !says(words.stack.lower, lower)) return undefined;
      shown = "deviations";
    } else if (even) {
      if (!says(even[1]!, upper) || !says(even[1]!, -lower)) return undefined;
      after = after.slice(even[0].length);
      shown = "deviations";
    } else if (tolerance.show !== "fit") return undefined;
  } else if (words.stack && shown !== "limits") return undefined;
  return { text: `${richText(before, missing)}<>${richText(after + (words.tail ?? ""), missing)}`, decimals: decimalsIn(number), shown };
}

/** The whole text as it stands on the sheet, the two lines of a stack on top of each other. */
function fixedText({ words }: SceneMeasure, missing: Set<string>): string {
  // Inside a stack these would end or divide it; a deviation has none of them.
  const line = (value: string): string => richText(value.replace(/[\\{};/#^]/g, ""), missing);
  const stack = words.stack ? `\\S${line(words.stack.upper)}^ ${line(words.stack.lower)};` : "";
  return `${richText(words.text, missing)}${stack}${richText(words.tail ?? "", missing)}`;
}

/** `geometry`: that of the measure with y up. Null for a dimension no program could measure, or with texts of the user that are too long for one. */
export function dimensionData(measure: SceneMeasure, geometry: MeasureGeometry, { unitMm, comma }: Numbers, missing: Set<string>): DimensionData | null {
  const angular = geometry.kind === "angle";
  const value = angular ? measure.value : measure.value / unitMm;
  const lengthFactor = 1 / (measure.factor * unitMm);
  const points = geometry.kind === "linear" ? [geometry.a, geometry.b, geometry.line, geometry.direction] : geometry.kind === "round" ? [geometry.centre, geometry.touch] : [geometry.apex, geometry.a, geometry.b, geometry.arc];
  if (![value, lengthFactor, ...points.flatMap((p) => [p.x, p.y])].every(Number.isFinite) || !(lengthFactor > 0)) return null;
  const placed = angular ? facing(geometry, value) : geometry;
  const own = measured(placed, lengthFactor);
  if (!(own > 1e-9)) return null;
  const { words, tolerance } = measure;
  const bound = boundText(measure, value, own, unitMm, missing);
  const usual = tolerance?.show === "limits" ? "limits" : tolerance?.show === "fit" && !words.stack ? "no" : "deviations";
  const lengths = angular ? 1 : unitMm;
  const text = bound?.text ?? fixedText(measure, missing);
  if (text.length > MOST_CHARS) return null;
  const said = words.stack ? Math.max(decimalsIn(words.stack.upper), decimalsIn(words.stack.lower)) : decimalsIn(/±\s*([\d.,]+)/.exec(words.text)?.[1] ?? "");
  return {
    geometry: placed,
    value,
    text,
    style: {
      lengthFactor,
      angular,
      decimals: bound?.decimals ?? 2,
      comma,
      framed: words.framed === true,
      ...(tolerance ? { tolerance: { upper: tolerance.upper / lengths, lower: tolerance.lower / lengths, shown: bound?.shown ?? usual, decimals: said } } : {}),
    },
  };
}
