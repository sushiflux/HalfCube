// Texts of a sheet: the width of a line without the font at hand, fitting a line into a cell, and how a length is written.
import { lengthNumberText } from "../document/display.ts";
import type { DocumentSettings, DrawingDimension } from "../document/types.ts";
import type { MeasureText } from "./types.ts";

export const DIAMETER = "\u2300";
export const SQUARE = "\u25a1";

// Advance widths of Geist at the regular weight of the sheet in thousandths of the em; its capitals are 710 high. The automatic dimensions are placed before any
// font is loaded, so these keep them apart; signs that are drawn as lines have the room of pdf/signs.ts.
const CAP_HEIGHT = 710;
const ADVANCE: Readonly<Record<string, number>> = {
  "0": 668, "1": 395, "2": 625, "3": 619, "4": 622, "5": 634, "6": 599, "7": 527, "8": 614, "9": 599,
  R: 676, "×": 508, ",": 207, ".": 207, "(": 282, ")": 282, "-": 419, " ": 246, "=": 542, t: 401,
  [DIAMETER]: 682, [SQUARE]: 653,
};
/** For every other character: wider than most letters, so a text is never taken to be narrower than it is. */
const ANY_ADVANCE = 750;

export function estimateWidth(text: string, height: number): number {
  let units = 0;
  for (const char of text) units += ADVANCE[char] ?? ANY_ADVANCE;
  return (units * height) / CAP_HEIGHT;
}

export const roundNoise = (n: number): number => {
  const r = Math.round(n * 1e6) / 1e6;
  return r === 0 ? 0 : r;
};

/** A length as the sheet writes it, like everywhere in the program: in the unit and with the decimals of the document, without the unit. */
export const sheetNumber = (mm: number, settings: DocumentSettings, decimalComma: boolean): string => {
  const text = lengthNumberText(roundNoise(mm), settings, decimalComma);
  return text === "-0" ? "0" : text;
};

/** A line made to fit a width: first smaller, down to `least`, then cut off with an ellipsis. */
export function fitText(measure: MeasureText, text: string, height: number, bold: boolean, width: number, least = 1.8): { text: string; height: number } {
  const full = measure(text, height, bold);
  if (full <= width) return { text, height };
  const smaller = Math.max(Math.min(least, height), (height * width) / full);
  if (measure(text, smaller, bold) <= width + 1e-9) return { text, height: smaller };
  const chars = Array.from(text);
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(`${chars.slice(0, middle).join("")}…`, smaller, bold) <= width) low = middle;
    else high = middle - 1;
  }
  return { text: `${chars.slice(0, low).join("")}…`, height: smaller };
}

/**
 * A text on several lines of at most `width`: broken behind spaces, hyphens, underscores and slashes, inside a word only where the word alone is too long. `cut`: it took
 * more than `most` lines, and the last one ends in an ellipsis.
 */
export function wrapText(measure: MeasureText, value: string, height: number, bold: boolean, width: number, most: number): { lines: string[]; cut: boolean } {
  const fits = (s: string): boolean => measure(s.trimEnd(), height, bold) <= width;
  const lines: string[] = [];
  let line = "";
  for (const token of value.trim().split(/(?<=[\s\-_/])/u)) {
    if (fits(line + token)) {
      line += token;
      continue;
    }
    if (line.trim()) lines.push(line.trimEnd());
    let rest = Array.from(token);
    while (rest.length > 1 && !fits(rest.join(""))) {
      let n = 1;
      while (n < rest.length && fits(rest.slice(0, n + 1).join(""))) n++;
      lines.push(rest.slice(0, n).join(""));
      rest = rest.slice(n);
      // Nobody reads this far; a huge text must not take all day.
      if (lines.length > most) break;
    }
    line = rest.join("");
    if (lines.length > most) break;
  }
  if (line.trim()) lines.push(line.trimEnd());
  if (lines.length <= most) return { lines, cut: false };
  let last = Array.from(lines[most - 1]!);
  while (last.length > 0 && !fits(`${last.join("")}…`)) last = last.slice(0, -1);
  return { lines: [...lines.slice(0, most - 1), `${last.join("")}…`], cut: true };
}

/** No word of the program is written smaller than this part of its size; before that it goes on another line. */
export const LEAST_SHARE = 0.85;

/**
 * A word of the program made to fit a width: a little smaller, else on up to `most` lines of the size `several` or a little less, broken between words as long as one of
 * them fits. What is longer than all that is written as fitText does it.
 */
export function fitLines(measure: MeasureText, value: string, height: number, bold: boolean, width: number, most: number, several = height): { lines: string[]; height: number } {
  const one = () => {
    const fitted = fitText(measure, value, height, bold, width);
    return { lines: [fitted.text], height: fitted.height };
  };
  if (most < 2 || measure(value, height, bold) * LEAST_SHARE <= width) return one();
  const least = LEAST_SHARE * height, sizes = [several, (several + least) / 2, least];
  for (const whole of [true, false]) for (const size of sizes) {
    if (whole && value.trim().split(/(?<=[\s\-_/])/u).some((word) => measure(word.trimEnd(), size, bold) > width)) continue;
    const { lines, cut } = wrapText(measure, value, size, bold, width, most);
    if (!cut) return { lines, height: size };
  }
  return one();
}

/** A text after a value that starts with one of these belongs to the number itself: no space between them. */
const CLINGS_AFTER = /^[\s°%‰"'′″’”×,.)\]]/;
/** The same for a text before a value, by how it ends. */
const CLINGS_BEFORE = /[\s([⌀Ø±]$/;

/** An angle on a sheet has at most two decimals whatever the document shows elsewhere; `number` only tells the decimal mark. */
export function angleOf(deg: number, number: (mm: number) => string): string {
  const text = String(Math.round(deg * 100) / 100);
  return number(0.5).includes(",") ? text.replace(".", ",") : text;
}

type Worded = { readonly kind: DrawingDimension["kind"]; readonly more?: readonly unknown[] | undefined; readonly before?: string | undefined; readonly after?: string | undefined };

/**
 * What stands around the number of a dimension: how often ("4× ") with the own text before it, the sign of its kind, and the own text behind it, each with the
 * space that belongs to it.
 */
export function dimensionFrame(d: Worded): { readonly lead: string; readonly sign: string; readonly after: string } {
  const count = d.more?.length ? `${d.more.length + 1}× ` : "";
  const sign = d.kind === "diameter" ? DIAMETER : d.kind === "radius" ? "R" : d.kind === "thickness" ? "t = " : "";
  const before = d.before && !CLINGS_BEFORE.test(d.before) ? `${d.before} ` : (d.before ?? "");
  const after = d.after && !CLINGS_AFTER.test(d.after) ? ` ${d.after}` : (d.after ?? "");
  return { lead: `${count}${before}`, sign, after };
}

/**
 * The number of a dimension with its signs: "4× R10", "⌀8,5", "(500)", "t = 38", "22,5°"; the own texts stand a space apart: "55 ± 1", "90° ± 1".
 */
export function dimensionText(d: Worded & { readonly bracket?: true | undefined }, value: number, number: (mm: number) => string): string {
  const { lead, sign, after } = dimensionFrame(d);
  const text = `${lead}${sign}${d.kind === "angle" ? `${angleOf(value, number)}°` : number(roundNoise(value))}${after}`;
  return d.bracket ? `(${text})` : text;
}
