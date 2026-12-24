// The parts of an id: a kind letter, for what came in with an inserted project a mark of letters (renumber.ts), and a number from the document counter:
// "l17", "lbz17". The number is unique among the elements of one sketch, with or without a mark, so it is what the 3D view calls a curve.
// Every place that needs the number of an id takes it from here: cutting off the first letter is wrong for an id with a mark.

/** The mark of an inserted project: letters a to y ended by z, so one mark is never the start of another. Several when a project was inserted in an inserted one. */
const MARKS = "(?:[a-y]+z)*";

const ID = new RegExp(`^[a-z]${MARKS}(\\d+)$`);

/** The number of an id ("l17" and "lbz17" give 17), or null for anything else (root, the fixed and the projected references of a sketch). */
export function idNumber(id: string): number | null {
  const m = ID.exec(id);
  return m ? Number(m[1]) : null;
}

/** A pattern that finds the ids with one of these kind letters as words in a text. */
export const idsInText = (letters: string): RegExp => new RegExp(`\\b[${letters}]${MARKS}\\d+\\b`, "g");

/** The mark for a number: 0 is "az", 24 "yz", 25 "baz". */
export function markOf(n: number): string {
  let letters = "";
  let rest = Math.max(0, Math.trunc(n));
  do {
    letters = String.fromCharCode(97 + (rest % 25)) + letters;
    rest = Math.floor(rest / 25);
  } while (rest > 0);
  return `${letters}z`;
}

/** The number a mark was made from (markOf). */
export const markNumber = (mark: string): number => Array.from(mark.slice(0, -1)).reduce((n, letter) => n * 25 + letter.charCodeAt(0) - 97, 0);

/** The id with the mark after its kind letter: "l17" becomes "lbz17". Order and equality of ids stay as they were. */
export function markedId(id: string, mark: string): string {
  if (id === "") return id;
  const first = String.fromCodePoint(id.codePointAt(0)!);
  return `${first}${mark}${id.slice(first.length)}`;
}
