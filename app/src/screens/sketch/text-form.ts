// What the text dialog of the sketch checks, on every key: the text, the font, the weight and the height become either the outlines the
// shape will store, or ONE concrete problem in the words of the interface ("the font Geist has no glyph for €"). Pure: no React, no tool,
// no engine; the tool (draw/text.ts) and the dialog (TextDialog.tsx) read the verdict, the tests ask it directly.
//
// The order of the verdict: the weight and the height first (a number that is wrong is wrong whatever the text), then the text itself, then
// what the whole sketch can bear. An untouched empty text is no problem yet, only the calm hint that it is needed: a dialog that has just
// opened must not open with a red message.
import { formatQuantity, lengthNumberText, parseValueInput, type QuantityParse } from "../../document/index.ts";
import type { DocumentSettings, Quantity } from "../../document/types.ts";
import { MAX_MODEL_EXTENT_MM, MAX_SKETCH_GEOMETRY } from "../../engine/generated/protocol.ts";
import { isFontLoaded, OutlineError, segmentCount, textOutline, WEIGHT_MAX, WEIGHT_MIN, type TextFont, type TextOutline } from "../../fonts/outline.ts";
import type { Translate } from "../../i18n/core.ts";
import { quantityErrorText, type SketchView } from "../../model/index.ts";

/** The texts of the four fields, as the user typed them. */
export interface TextFormValues {
  text: string;
  font: TextFont;
  /** The weight as typed (whole number text). */
  weight: string;
  /** The height as typed in the document unit; null: not typed yet, it shows the start value (10 mm). */
  height: string | null;
}

/** What the user has changed so far: an untouched empty text is calm. */
export interface TextTouched {
  text: boolean;
}

/** The start height of a text: 10 mm like every length of a function. */
export const TEXT_START_HEIGHT_MM = 10;

export const TEXT_START_WEIGHT = 400;

export const startForm = (): TextFormValues => ({ text: "", font: "Geist", weight: String(TEXT_START_WEIGHT), height: null });

/** What reads the height and the numbers of the dialog: the document unit and the decimal separator. */
export interface TextFormLocale {
  settings?: DocumentSettings | undefined;
  decimalComma: boolean;
}

/** The height field's text: what was typed, or the start height written in the document unit. */
export function heightText(form: TextFormValues, locale: TextFormLocale): string {
  if (form.height !== null) return form.height;
  return locale.settings ? lengthNumberText(TEXT_START_HEIGHT_MM, locale.settings, locale.decimalComma) : String(TEXT_START_HEIGHT_MM);
}

/** Everything that can be wrong with the dialog's values, as data; textProblemText gives the words. */
export type TextProblem =
  | { code: "weightEmpty" }
  | { code: "weightInteger"; text: string }
  | { code: "weightRange"; weight: number }
  | { code: "height"; parse: Extract<QuantityParse, { ok: false }> }
  | { code: "emptyText" }
  | { code: "lineBreak" }
  | { code: "noOutline" }
  | { code: "missingGlyphs"; font: TextFont; chars: string[] }
  | { code: "tooWide"; width: number }
  | { code: "tooManyOutlines"; count: number; allowed: number }
  | { code: "fontsLoading" }
  | { code: "fontsFailed"; message: string }
  | { code: "refused"; message: string };

/** What the dialog's values come to. */
export type TextVerdict =
  | {
      ok: true;
      text: string;
      font: TextFont;
      weight: number;
      /** The height of the capital letters, a plain length in mm. */
      height: Quantity;
      outline: TextOutline;
    }
  | {
      ok: false;
      problem: TextProblem;
      /** The field the problem belongs to; the message sits under the fields in any case. */
      field: "text" | "weight" | "height" | "font";
      /** Shown in the error colour; false for the calm hints (nothing typed yet, fonts still loading). */
      shown: boolean;
    };

/** How many points, curves and text outline segments the sketch has: what the geometry limit of a sketch counts. */
export function sketchGeometryCount(view: SketchView): number {
  const outlines = view.texts.reduce((sum, t) => sum + segmentCount(t.contours), 0);
  return view.points.length + view.lines.length + view.circles.length + view.arcs.length + view.ellipses.length + view.ellipseArcs.length + view.splines.length + view.conics.length + outlines;
}

/** The two points a new text adds to the sketch (its anchor and the end of its baseline); the outlines come on top. */
const NEW_POINTS = 2;

export interface CheckInput {
  form: TextFormValues;
  touched: TextTouched;
  locale: TextFormLocale;
  /** Why the fonts are not there, when loading failed (read from fonts/load.ts); absent: still loading. */
  fontsFailed?: string | undefined;
  /** The sketch the text goes into: its own geometry counts towards the limit. Absent: only the text itself is counted. */
  view?: SketchView | undefined;
  /** Where the anchor lies (mm), for the reach of the text. Absent: not checked. */
  at?: readonly [number, number] | undefined;
}

/** Reads the weight text: a whole number from 100 to 900. */
function readWeight(text: string): { ok: true; weight: number } | { ok: false; problem: TextProblem } {
  const t = text.trim();
  if (t === "") return { ok: false, problem: { code: "weightEmpty" } };
  if (!/^[0-9]+$/.test(t)) return { ok: false, problem: { code: "weightInteger", text } };
  const weight = Number(t);
  if (weight < WEIGHT_MIN || weight > WEIGHT_MAX) return { ok: false, problem: { code: "weightRange", weight } };
  return { ok: true, weight };
}

/** Reads the height: a plain length (no names of the document; a formula of numbers is computed and kept as its value). */
function readHeight(text: string, locale: TextFormLocale): { ok: true; height: Quantity } | { ok: false; problem: TextProblem } {
  const options = { kind: "length" as const, decimalComma: locale.decimalComma, ...(locale.settings ? { settings: locale.settings } : {}) };
  const parse = parseValueInput(text, { ...options, sign: "positive" });
  if (!parse.ok) {
    // A typed 0 has words of its own ("must not be 0"), apart from a negative number ("must be greater than 0").
    if (parse.error === "notPositive") {
      const any = parseValueInput(text, { ...options, sign: "any" });
      if (any.ok && any.value.value === 0) return { ok: false, problem: { code: "height", parse: { ...parse, error: "zero" } } };
    }
    return { ok: false, problem: { code: "height", parse } };
  }
  return { ok: true, height: { value: parse.value.value, unit: "mm" } };
}

/** The verdict on the values of the dialog. */
export function checkText({ form, touched, locale, fontsFailed, view, at }: CheckInput): TextVerdict {
  const weight = readWeight(form.weight);
  if (!weight.ok) return { ok: false, problem: weight.problem, field: "weight", shown: true };
  // A height that was never typed is the start value, exactly 10 mm: reading its text back (rounded to the decimals of the unit) would not be.
  const height = form.height === null ? { ok: true as const, height: { value: TEXT_START_HEIGHT_MM, unit: "mm" as const } } : readHeight(form.height, locale);
  if (!height.ok) return { ok: false, problem: height.problem, field: "height", shown: true };
  if (form.text === "") return { ok: false, problem: { code: "emptyText" }, field: "text", shown: touched.text };
  if (!isFontLoaded(form.font)) {
    return { ok: false, problem: fontsFailed !== undefined ? { code: "fontsFailed", message: fontsFailed } : { code: "fontsLoading" }, field: "font", shown: fontsFailed !== undefined };
  }
  let outline: TextOutline;
  try {
    outline = textOutline({ text: form.text, font: form.font, weight: weight.weight, height: height.height.value });
  } catch (e) {
    if (!(e instanceof OutlineError)) throw e;
    const p = e.problem;
    switch (p.code) {
      case "emptyText":
      case "lineBreak":
      case "noOutline":
        return { ok: false, problem: { code: p.code }, field: "text", shown: true };
      case "missingGlyphs":
        return { ok: false, problem: { code: "missingGlyphs", font: p.font, chars: p.chars }, field: "text", shown: true };
      case "tooWide":
        return { ok: false, problem: { code: "tooWide", width: p.width }, field: "height", shown: true };
      case "fontNotLoaded":
        return { ok: false, problem: { code: "fontsLoading" }, field: "font", shown: false };
      case "weight":
        return { ok: false, problem: { code: "weightRange", weight: p.weight }, field: "weight", shown: true };
      case "height":
      case "outlineBroken":
        return { ok: false, problem: { code: "refused", message: e.message }, field: "text", shown: true };
    }
  }
  const count = (view ? sketchGeometryCount(view) : 0) + NEW_POINTS + segmentCount(outline.contours);
  if (count > MAX_SKETCH_GEOMETRY) return { ok: false, problem: { code: "tooManyOutlines", count, allowed: MAX_SKETCH_GEOMETRY }, field: "text", shown: true };
  if (at && Math.max(Math.abs(at[0]), Math.abs(at[1])) + outline.advance > MAX_MODEL_EXTENT_MM) {
    return { ok: false, problem: { code: "tooWide", width: outline.advance }, field: "text", shown: true };
  }
  return { ok: true, text: form.text, font: form.font, weight: weight.weight, height: height.height, outline };
}

/** The sentence of a problem, in the language of `t`. */
export function textProblemText(t: Translate, problem: TextProblem, locale: TextFormLocale): string {
  switch (problem.code) {
    case "weightEmpty":
      return t("sketch.text.problem.weightEmpty", { min: WEIGHT_MIN, max: WEIGHT_MAX });
    case "weightInteger":
      return t("sketch.text.problem.weightInteger", { text: problem.text.trim(), min: WEIGHT_MIN, max: WEIGHT_MAX });
    case "weightRange":
      return t("sketch.text.problem.weightRange", { weight: problem.weight, min: WEIGHT_MIN, max: WEIGHT_MAX });
    case "height":
      // 0 and a negative number have words of this dialog (the height is the height of the capital letters); every other reading problem
      // has the words every length field has.
      if (problem.parse.error === "empty") return t("sketch.text.problem.heightEmpty");
      if (problem.parse.error === "zero") return t("sketch.text.problem.heightZero");
      if (problem.parse.error === "notPositive") return t("sketch.text.problem.heightNotPositive");
      return quantityErrorText(t, problem.parse, "length", locale.decimalComma);
    case "emptyText":
      return t("sketch.text.problem.emptyText");
    case "lineBreak":
      return t("sketch.text.problem.lineBreak");
    case "noOutline":
      return t("sketch.text.problem.noOutline");
    case "missingGlyphs":
      return t(problem.chars.length === 1 ? "sketch.text.problem.missingGlyphOne" : "sketch.text.problem.missingGlyphMany", { font: problem.font, chars: listOfChars(t, problem.chars) });
    case "tooWide":
      return t("sketch.text.problem.tooWide", {
        width: formatQuantity({ value: problem.width, unit: "mm" }, locale.decimalComma, locale.settings),
        allowed: formatQuantity({ value: MAX_MODEL_EXTENT_MM, unit: "mm" }, locale.decimalComma, locale.settings),
      });
    case "tooManyOutlines":
      return t("sketch.text.problem.tooManyOutlines", { count: problem.count, allowed: problem.allowed });
    case "fontsLoading":
      return t("sketch.text.problem.fontsLoading");
    case "fontsFailed":
      return t("sketch.text.problem.fontsFailed", { message: problem.message });
    case "refused":
      return t("sketch.text.problem.refused", { message: problem.message });
  }
}

/** „€“, „漢“ and „字“ (“€”, “漢” and “字” in English): the characters quoted in the marks of the language, at most five, then "…". */
function listOfChars(t: Translate, chars: readonly string[]): string {
  const shown = chars.slice(0, 5).map((char) => t("sketch.text.problem.quotedChar", { char }));
  return chars.length > 5 ? `${shown.join(", ")} …` : shown.join(", ");
}

/** The calm line under the fields while all is well: how wide the text is and what a click does. */
export function textHintText(t: Translate, verdict: Extract<TextVerdict, { ok: true }>, locale: TextFormLocale): string {
  return t("sketch.text.hint", { width: formatQuantity({ value: verdict.outline.advance, unit: "mm" }, locale.decimalComma, locale.settings) });
}
