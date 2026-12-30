// Texts of the user in a DXF file. The file has its own signs for commands inside a text (a backslash, braces, a caret, %%), and a name must never act as one: what is
// written here is read back as the same letters, whatever they are. Pure functions.
import { DIAMETER } from "../../text.ts";

/** Stands for a character the file cannot say. */
const NO_SIGN = "?";
/** A text of several lines may be split over groups of this many characters. */
const CHUNK = 250;
/** The longest value of one group; with a longer one other programs refuse the whole file. */
export const MOST_CHARS = 2049;

/**
 * The pieces of a text, none of which may be cut apart. `rich`: for a text that knows formatting (MTEXT and the text of a dimension), where backslash and braces are
 * commands; a plain TEXT knows only codes. `missing` collects what had to be replaced: characters beyond the four digits a code has.
 */
function pieces(value: string, rich: boolean, missing: Set<string>): string[] {
  const out: string[] = [];
  let before = "";
  for (const char of value) {
    const code = char.codePointAt(0)!;
    let piece: string;
    if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(char)) piece = " ";
    // A percent sign right before it would be taken for a part of it.
    else if (char === DIAMETER) piece = before === "%" ? " %%c" : "%%c";
    else if (code > 0xffff || (code >= 0xd800 && code <= 0xdfff)) {
      missing.add(char);
      piece = NO_SIGN;
    } else if (code > 0x7e) piece = `\\U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
    else if (char === "\\") piece = rich ? "\\\\" : "\\";
    else if (rich && (char === "{" || char === "}")) piece = `\\${char}`;
    // A caret and the letter behind it are one control character; with a space behind it, it is a caret.
    else if (char === "^") piece = "^ ";
    // "\U+" and "\M+" begin a code even behind a backslash that is escaped, in programs that read the codes first.
    else if (before === "\\" && /[um]/i.test(char)) piece = `\\U+00${code.toString(16).toUpperCase()}`;
    // Two of them begin a sign or a line under the text, and there is no way to write them that every program reads as two: a space keeps them apart.
    else if (char === "%" && (before === "%" || before === DIAMETER)) piece = " %";
    // In a dimension <> stands for the measured number and [] for the one in another unit.
    else if (rich && ((char === ">" && before === "<") || (char === "]" && before === "["))) piece = ` ${char}`;
    else piece = char;
    out.push(piece);
    before = char;
  }
  return out;
}

export const plainText = (value: string, missing: Set<string>): string => pieces(value, false, missing).join("");
export const richText = (value: string, missing: Set<string>): string => pieces(value, true, missing).join("");

/** The same for MTEXT: all but the last chunk go into groups of code 3. No sign is cut in two. */
export function richChunks(value: string, missing: Set<string>): string[] {
  const chunks = [""];
  for (const piece of pieces(value, true, missing)) {
    if (chunks.at(-1)!.length + piece.length > CHUNK) chunks.push("");
    chunks[chunks.length - 1] += piece;
  }
  return chunks;
}
