// The outlines of a line of text: the letters of the shipped fonts (Geist, Geist Mono) at a weight of the font's own weight axis, as closed
// curves in the text frame. A sketch text stores these outlines (SketchText.contours), so the document shows the same letters on every
// computer and never reads a font again; this file is the one place that turns text, font and weight into those numbers.
//
// The text frame (document schema TextContour): mm, x along the baseline from the anchor, y across it towards the left of the baseline
// direction, so for text that runs to the right y points up, like the font's own y axis. The height of the capital letters (the "height" of
// the text) is the scale: capHeight font units are `height` mm.
//
// fontkit runs in the renderer (a browser bundle: no Node Buffer, no file system). The font bytes come from the caller (fonts/load.ts reads
// the shipped files through their asset URLs; the tests read them from disk), so this file does no input or output itself.
import * as fontkit from "fontkit";
import type { TextContour } from "../document/types.ts";
import { MAX_MODEL_EXTENT_MM } from "../engine/generated/protocol.ts";
import { unionOutlines } from "./union.ts";

// fontkit's whole entry is imported: it registers every font format and shaper, which the shipped WOFF2 files and their Latin text do not
// need all of. The leaner entry ("fontkit/core" with the TTFFont and WOFF2Font formats registered by hand) would leave about 100 kB out of the
// bundle, but it also leaves out the code of the dfa package, which the list of third-party components names as part of fontkit (checked by
// `npm run check:notices-bundle`); switch to it together with that list.

export type TextFont = "Geist" | "Geist Mono";
export const TEXT_FONTS: readonly TextFont[] = ["Geist", "Geist Mono"];

/** The weight range of both fonts (the "wght" axis of the variable files). */
export const WEIGHT_MIN = 100;
export const WEIGHT_MAX = 900;
export const WEIGHT_DEFAULT = 400;

/** The stored coordinates keep five decimals (1e-5 mm): far below anything a sketch can show, and short in the file. */
const DECIMALS = 1e5;

/** The outline of one line of text, in the text frame. */
export interface TextOutline {
  /** The length of the baseline in mm: the sum of the advances of all glyphs, kerning included, trailing spaces included. */
  advance: number;
  /** One closed outline per boundary of the area the letters fill (a letter with a counter has two); outlines neither cross nor overlap. */
  contours: TextContour[];
}

/** What went wrong with a request for an outline; the interface says it in its own words (screens/sketch/text-form.ts). */
export type OutlineProblem =
  | { code: "fontNotLoaded"; font: TextFont }
  | { code: "emptyText" }
  | { code: "lineBreak" }
  | { code: "weight"; weight: number }
  | { code: "height"; height: number }
  | { code: "missingGlyphs"; font: TextFont; chars: string[] }
  | { code: "noOutline" }
  | { code: "outlineBroken"; message: string }
  | { code: "tooWide"; width: number };

export class OutlineError extends Error {
  readonly problem: OutlineProblem;
  constructor(problem: OutlineProblem, message: string) {
    super(message);
    this.name = "OutlineError";
    this.problem = problem;
  }
}

// ------------------------------------------------------------------------------------------------ the loaded fonts

const loaded = new Map<TextFont, fontkit.Font>();
/** The variation of a font at a weight is built once and kept (typing a text asks for the same weight again and again); few entries only. */
const variations = new Map<string, fontkit.Font>();
const MAX_VARIATIONS = 24;

/** Reads the bytes of a font file (WOFF2) and keeps the font under its name; a font registered before is replaced. */
export function registerFont(name: TextFont, bytes: Uint8Array): void {
  const font = fontkit.create(bytes);
  const axis = font.variationAxes.wght;
  if (!axis) throw new Error(`The font file for ${name} has no weight axis (wght); the text tool needs a variable font.`);
  loaded.set(name, font);
  for (const key of [...variations.keys()]) if (key.startsWith(`${name}:`)) variations.delete(key);
}

export const isFontLoaded = (name: TextFont): boolean => loaded.has(name);

/** Forgets every registered font (tests). */
export function forgetFonts(): void {
  loaded.clear();
  variations.clear();
}

function fontAt(name: TextFont, weight: number): fontkit.Font {
  const base = loaded.get(name);
  if (!base) throw new OutlineError({ code: "fontNotLoaded", font: name }, `The font ${name} is not loaded yet.`);
  const key = `${name}:${weight}`;
  let font = variations.get(key);
  if (!font) {
    font = base.getVariation({ wght: weight });
    if (variations.size >= MAX_VARIATIONS) variations.delete(variations.keys().next().value as string);
    variations.set(key, font);
  }
  return font;
}

// ------------------------------------------------------------------------------------------------ rules of an outline

/** The numbers that follow a segment code: 0 start (x y), 1 line (x y), 2 quadratic (cx cy x y), 3 cubic (c1x c1y c2x c2y x y). */
export const SEGMENT_NUMBERS: Readonly<Record<number, number>> = { 0: 2, 1: 2, 2: 4, 3: 6 };

/**
 * Whether the outlines are what the engine reads (protocol rules for a text): at least one outline, each starting with code 0 and with code 0
 * only there, every code with its own count of numbers, every number finite and within the model extent. null: they are. Otherwise the first
 * thing wrong, as an English sentence with its place.
 */
export function contourProblem(contours: readonly TextContour[]): string | null {
  if (contours.length === 0) return "A text needs at least one outline.";
  for (let c = 0; c < contours.length; c++) {
    const path = contours[c]!.path;
    const where = `contours[${c}].path`;
    if (path.length === 0 || path[0] !== 0) return `${where} must start with code 0 (the start point).`;
    for (let i = 0; i < path.length; ) {
      const code = path[i]!;
      const count = SEGMENT_NUMBERS[code];
      if (count === undefined) return `${where}[${i}] is ${code}, not a segment code (0 start, 1 line, 2 quadratic, 3 cubic).`;
      if (code === 0 && i > 0) return `${where}[${i}]: code 0 (start) may only stand at the beginning of an outline.`;
      if (i + count > path.length - 1) return `${where}: the segment with code ${code} at ${i} has fewer than ${count} numbers.`;
      for (let k = 1; k <= count; k++) {
        const v = path[i + k]!;
        if (!Number.isFinite(v)) return `${where}[${i + k}] is not a finite number.`;
        if (Math.abs(v) > MAX_MODEL_EXTENT_MM) return `${where}[${i + k}] is ${v} mm; every length and coordinate may be at most ${MAX_MODEL_EXTENT_MM} mm in absolute value.`;
      }
      i += count + 1;
    }
  }
  return null;
}

/** The number of segments of the outlines (the start points do not count): what the sketch's geometry limit counts for a text. */
export function segmentCount(contours: readonly TextContour[]): number {
  let n = 0;
  for (const { path } of contours) {
    for (let i = 0; i < path.length; ) {
      const code = path[i]!;
      if (code !== 0) n++;
      i += (SEGMENT_NUMBERS[code] ?? path.length) + 1;
    }
  }
  return n;
}

// ------------------------------------------------------------------------------------------------ outlines

// A line break: carriage return, line feed and the two Unicode separators of lines and paragraphs (written without escapes: the
// separators would end the line of source code).
const LINE_BREAK = new RegExp("[\r\n" + String.fromCharCode(0x2028, 0x2029) + "]");

const round = (v: number): number => Math.round(v * DECIMALS) / DECIMALS + 0; // + 0 turns -0 into 0

export interface OutlineRequest {
  text: string;
  font: TextFont;
  /** 100 to 900 (whole numbers). */
  weight: number;
  /** The height of the capital letters in mm; greater than 0. */
  height: number;
}

/**
 * The outlines of the text: per letter the outline of the area the font fills, counters (the hole of an "o") as outlines of their own. The
 * fonts build many letters from overlapping outlines (an "L" from a stem and a foot, a "t" from a stem and a crossbar), which a font renderer
 * hides by its nonzero fill; the sketch draws every outline as a curve, so the outlines are merged first (fonts/union.ts) and the letters
 * show no lines inside. Lines and Bezier segments stay what they are in the font. Throws an OutlineError (with its `problem`) when the
 * request cannot be made: a font that is not loaded, no text, a line break, a weight or height out of range, characters without a glyph,
 * nothing visible (only spaces), a text wider than the model. The layout is the font's own (kerning, ligatures); the advance is the whole
 * line including trailing spaces.
 */
export function textOutline(request: OutlineRequest): TextOutline {
  const { advance, scale, paths } = layoutPaths(request);
  const contours: TextContour[] = [];
  for (const merged of unionOutlines(paths)) {
    const path = closedOutline(withoutEmpty(toMm(merged, scale)));
    if (path) contours.push({ path });
  }
  return finish(advance, contours);
}

/** The path without segments that the rounding left without length (every number of the segment equal to the point it starts at). */
function withoutEmpty(path: readonly number[]): number[] {
  const out = [path[0]!, path[1]!, path[2]!];
  let x = path[1]!;
  let y = path[2]!;
  for (let i = 3; i < path.length; ) {
    const count = SEGMENT_NUMBERS[path[i]!] ?? path.length;
    const numbers = path.slice(i + 1, i + 1 + count);
    let empty = true;
    for (let k = 0; k < numbers.length; k += 2) if (numbers[k] !== x || numbers[k + 1] !== y) empty = false;
    if (!empty) {
      out.push(path[i]!, ...numbers);
      x = numbers[numbers.length - 2]!;
      y = numbers[numbers.length - 1]!;
    }
    i += count + 1;
  }
  return out;
}

/**
 * The outlines of the text exactly as the font draws them, before they are merged: overlapping and crossing where the font builds a letter
 * from several strokes. Only for checking what textOutline does (the tests measure the overlaps with it); a sketch never stores these.
 */
export function fontOutline(request: OutlineRequest): TextOutline {
  const { advance, scale, paths } = layoutPaths(request);
  const contours: TextContour[] = [];
  for (const raw of paths) {
    const path = closedOutline(toMm(raw, scale));
    if (path) contours.push({ path });
  }
  return finish(advance, contours);
}

/** A path in font units as mm in the text frame: every number after a code scaled and rounded, the codes kept. */
function toMm(path: readonly number[], scale: number): number[] {
  const out = [...path];
  for (let i = 0; i < out.length; ) {
    const count = SEGMENT_NUMBERS[out[i]!] ?? 0;
    for (let k = 1; k <= count; k++) out[i + k] = round(out[i + k]! * scale);
    i += count + 1;
  }
  return out;
}

function finish(advance: number, contours: TextContour[]): TextOutline {
  if (advance > MAX_MODEL_EXTENT_MM) throw new OutlineError({ code: "tooWide", width: advance }, `The text is ${advance} mm long; every length may be at most ${MAX_MODEL_EXTENT_MM} mm.`);
  if (contours.length === 0) throw new OutlineError({ code: "noOutline" }, "The text has no visible character (only spaces).");
  const broken = contourProblem(contours);
  if (broken) throw new OutlineError({ code: "outlineBroken", message: broken }, broken);
  return { advance, contours };
}

/**
 * The checked request laid out: the advance in mm, the scale from font units to mm, and every subpath of every glyph in font units, moved to
 * its place on the line (the code format of TextContour.path, not yet scaled or rounded).
 */
function layoutPaths(request: OutlineRequest): { advance: number; scale: number; paths: number[][] } {
  const { text, font: name, weight, height } = request;
  if (text.length === 0) throw new OutlineError({ code: "emptyText" }, "The text is empty.");
  if (LINE_BREAK.test(text)) throw new OutlineError({ code: "lineBreak" }, "A text is one line; it must not contain a line break.");
  if (!Number.isInteger(weight) || weight < WEIGHT_MIN || weight > WEIGHT_MAX) {
    throw new OutlineError({ code: "weight", weight }, `The weight ${weight} is not a whole number from ${WEIGHT_MIN} to ${WEIGHT_MAX}.`);
  }
  if (!Number.isFinite(height) || !(height > 0)) throw new OutlineError({ code: "height", height }, `The height ${height} is not greater than 0.`);
  const font = fontAt(name, weight);
  const missing: string[] = [];
  for (const ch of text) {
    // A code point the font does not map has no glyph (it would be drawn as the empty box of the font).
    if (!font.hasGlyphForCodePoint(ch.codePointAt(0)!) && !missing.includes(ch)) missing.push(ch);
  }
  if (missing.length > 0) {
    throw new OutlineError({ code: "missingGlyphs", font: name, chars: missing }, `The font ${name} has no glyph for ${missing.map((c) => `"${c}"`).join(", ")}.`);
  }

  const scale = height / font.capHeight;
  const run = font.layout(text);
  const paths: number[][] = [];
  let pen = 0;
  run.glyphs.forEach((glyph, i) => {
    const pos = run.positions[i]!;
    const dx = pen + pos.xOffset;
    const dy = pos.yOffset;
    pen += pos.xAdvance;
    let current: number[] | null = null;
    const x = (v: number) => v + dx;
    const y = (v: number) => v + dy;
    for (const { command, args: a } of glyph.path.commands) {
      if (command === "moveTo") {
        current = [0, x(a[0]!), y(a[1]!)];
        paths.push(current);
      } else if (!current) {
        continue;
      } else if (command === "lineTo") current.push(1, x(a[0]!), y(a[1]!));
      else if (command === "quadraticCurveTo") current.push(2, x(a[0]!), y(a[1]!), x(a[2]!), y(a[3]!));
      else if (command === "bezierCurveTo") current.push(3, x(a[0]!), y(a[1]!), x(a[2]!), y(a[3]!), x(a[4]!), y(a[5]!));
      else if (command === "closePath") current = null;
    }
  });
  return { advance: round(pen * scale), scale, paths };
}

/**
 * One finished subpath as a closed outline: a last straight segment that only goes back to the start is dropped (the outline closes by
 * itself), and an outline that encloses nothing (a start point and at most one straight segment) is left out (null).
 */
function closedOutline(path: number[]): number[] | null {
  let segments = 0;
  let last = -1;
  for (let i = 0; i < path.length; i += SEGMENT_NUMBERS[path[i]!]! + 1) {
    if (path[i] !== 0) {
      segments++;
      last = i;
    }
  }
  if (last > 0 && path[last] === 1 && path[last + 1] === path[1] && path[last + 2] === path[2]) {
    path.length = last;
    segments--;
  }
  // A single curve that comes back to its start still encloses an area; a single line, or none, does not.
  return segments >= 2 || (segments === 1 && path[3] !== 1) ? path : null;
}
