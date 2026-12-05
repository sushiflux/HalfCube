// Every message the text dialog can show under its fields, worded in the active language with the longest numbers it can carry. The dialog
// hands them to its frame as the room to keep (FeatureDialog's messageReserve), so the longest of them decides how tall the message area is
// and no message, however long, moves a row or a button. Pure: no React.
//
// Left out on purpose: the two messages that carry a text from outside the dialog (a failure of the font files, a refusal quoted from the
// engine). They are rare technical failures, not part of normal typing.
import { MAX_SKETCH_GEOMETRY } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import { startForm, checkText, textProblemText, type TextFormLocale, type TextProblem } from "./text-form.ts";

/** Readings the height field refuses, each for a different reason: empty, zero, negative, words, an unknown unit, an angle, too large, a formula that is cut off. */
const HEIGHT_PROBES = ["", "0", "-5", "abc", "10 furlong", "10°", "99999999999", "1,2,3", "(((", "10 +"];
/** Readings the weight field refuses: empty, not a number, out of range. */
const WEIGHT_PROBES = ["", "40x", "50", "99999"];

/** The problems that do not come from a number: they are worded from their data directly, with the longest values. */
const TEXT_PROBLEMS: readonly TextProblem[] = [
  { code: "emptyText" },
  { code: "lineBreak" },
  { code: "noOutline" },
  { code: "missingGlyphs", font: "Geist Mono", chars: ["😀"] },
  { code: "missingGlyphs", font: "Geist Mono", chars: ["€", "😀", "漢", "字", "ß", "ø", "ñ"] },
  { code: "tooWide", width: 123456.78 },
  { code: "tooManyOutlines", count: 99999, allowed: MAX_SKETCH_GEOMETRY },
  { code: "fontsLoading" },
];

/** The texts, without doubles. */
export function textMessageCandidates(t: Translate, locale: TextFormLocale): string[] {
  const texts = new Set<string>();
  const form = startForm();
  for (const weight of WEIGHT_PROBES) {
    const verdict = checkText({ form: { ...form, text: "A", weight }, touched: { text: true }, locale });
    if (!verdict.ok) texts.add(textProblemText(t, verdict.problem, locale));
  }
  for (const height of HEIGHT_PROBES) {
    const verdict = checkText({ form: { ...form, text: "A", height }, touched: { text: true }, locale });
    if (!verdict.ok) texts.add(textProblemText(t, verdict.problem, locale));
  }
  for (const problem of TEXT_PROBLEMS) texts.add(textProblemText(t, problem, locale));
  // The calm line while all is well, with a wide number.
  texts.add(t("sketch.text.hint", { width: "99999,99 mm" }));
  return [...texts];
}
