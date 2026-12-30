// Texts that go into a document, whole: a name is never cut inside a character, and no text holds a half one. JavaScript stores an emoji as two halves (a surrogate
// pair), and a text cut between them, or the name of a Windows file, can hold one half alone. No UTF-8 text and no JSON reader outside of JavaScript takes such a
// half, so a document with one could not be saved. Pure functions, tested in Node.

/** Methods of every string that the TypeScript library in use does not list yet. */
type WellFormed = string & { isWellFormed(): boolean; toWellFormed(): string };

/** Whether the text has no half of a character. */
export const isWhole = (text: string): boolean => (text as WellFormed).isWellFormed();

/** The text with the replacement character U+FFFD for every half of a character. */
export const wholeText = (text: string): string => (text as WellFormed).toWellFormed();

/** The text without halves of characters: for what comes in, where a replacement character would only be in the way. */
export const withoutHalves = (text: string): string => (isWhole(text) ? text : text.replace(/\p{Surrogate}/gu, ""));

let segmenter: Intl.Segmenter | null = null;

/**
 * The beginning of the text that is at most `max` long, cut between characters as a reader sees them (an emoji of several parts and a letter with its accents stay
 * whole) and without halves. `length`: what the limit counts, UTF-16 units unless it says otherwise.
 */
export function shortened(text: string, max: number, length: (text: string) => number = (t) => t.length): string {
  const whole = withoutHalves(text);
  if (length(whole) <= max) return whole;
  const fitting = (parts: Iterable<string>): string => {
    let out = "", used = 0;
    for (const part of parts) {
      used += length(part);
      if (used > max) break;
      out += part;
    }
    return out;
  };
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const segments = segmenter.segment(whole);
  // A single character can have more parts than there is room; then as many of them as fit.
  return fitting((function* () { for (const { segment } of segments) yield segment; })()) || fitting(whole);
}

/** JSON text without halves of characters. JSON.stringify writes one as an escape (backslash, u, d83d), which other readers refuse for the whole text. */
export function jsonText(value: unknown): string {
  const text = JSON.stringify(value);
  // A backslash of the content is written as two, so an escape is only one when the backslashes before it are paired off.
  return text.includes("\\ud") ? text.replace(/\\(?:\\|ud[89a-f][0-9a-f]{2})/g, (found) => (found === "\\\\" ? found : "\ufffd")) : text;
}

/** Whether a text in the value has a half. What is the same object in `known` is not looked at. No lists are made on the way: this runs with every change of a document. */
function hasHalf(value: unknown, known: unknown): boolean {
  if (typeof value === "string") return !isWhole(value);
  if (value === known || value === null || typeof value !== "object") return false;
  const before = (known !== null && typeof known === "object" ? known : {}) as Record<string, unknown>;
  for (const key in value) if (hasHalf((value as Record<string, unknown>)[key], before[key])) return true;
  return false;
}

/**
 * The value with every text in it whole (wholeText); the same object when all are. What is the same object in `known` was looked at before and is not looked at again.
 */
export function withWholeTexts<T>(value: T, known?: unknown): T {
  if (!hasHalf(value, known)) return value;
  const settled = (v: unknown): unknown => {
    if (typeof v === "string") return wholeText(v);
    if (Array.isArray(v)) return v.map(settled);
    return v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, settled(x)])) : v;
  };
  return settled(value) as T;
}

/** Where the value has a half of a character, as paths below `path`; at most `max`. */
export function halfTexts(value: unknown, path: string, max: number): string[] {
  const out: string[] = [];
  const visit = (v: unknown, at: string): void => {
    if (out.length >= max || !hasHalf(v, undefined)) return;
    if (typeof v === "string") out.push(at);
    else if (Array.isArray(v)) v.forEach((x, i) => visit(x, `${at}[${i}]`));
    else for (const [k, x] of Object.entries(v as object)) visit(x, `${at}.${k}`);
  };
  visit(value, path);
  return out;
}
