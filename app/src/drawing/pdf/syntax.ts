// The words of a PDF file: numbers, strings and the objects with their table of positions. Everything that goes into a file passes through here, so this is where
// it is made sure that no value of a scene can change the structure of the file: numbers are finite and written without an exponent, texts only as hexadecimal digits.

/** A scene cannot be written: it is still being calculated, or it holds something that is no drawing. */
export class PdfError extends Error {
  readonly code: "pending" | "badScene";

  constructor(code: PdfError["code"], message: string) {
    super(message);
    this.name = "PdfError";
    this.code = code;
  }
}

/** Far beyond any paper; a number past it is a mistake, and writing it would only make a file no reader opens. */
const MAX_NUMBER = 1e6;

/**
 * A number with at most five decimals (1e-5 mm). Never an exponent, never NaN: PDF knows neither. A value that is no number stops the whole file, because a sheet
 * with a line missing would be worse than no sheet.
 */
export function num(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_NUMBER) throw new PdfError("badScene", `A value of the sheet is no usable number: ${value}.`);
  // Rounded to five decimals the smallest value that is not zero is 0.00001, which JavaScript still writes without an exponent. "+ 0" turns -0 into 0.
  return String(Math.round(value * 1e5) / 1e5 + 0);
}

export const hex2 = (value: number): string => value.toString(16).padStart(2, "0");
export const hex4 = (value: number): string => value.toString(16).padStart(4, "0");

/** A code point as the hexadecimal UTF-16BE a ToUnicode table holds; a lone surrogate is written as the replacement character. */
export function utf16Hex(codePoint: number): string {
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return "fffd";
  if (codePoint <= 0xffff) return hex4(codePoint);
  const high = 0xd800 + ((codePoint - 0x10000) >> 10);
  const low = 0xdc00 + ((codePoint - 0x10000) & 0x3ff);
  return hex4(high) + hex4(low);
}

/** A text string of the document (title, author): UTF-16BE with its byte order mark, as hexadecimal digits, so no character has any meaning to the file. */
export function textString(text: string): string {
  let out = "<feff";
  for (const ch of text) out += utf16Hex(ch.codePointAt(0)!);
  return `${out}>`;
}

const encoder = new TextEncoder();

/** Bytes of ASCII text (all of the structure is ASCII). */
export const ascii = (text: string): Uint8Array => encoder.encode(text);

export type ObjectBody = string | readonly (string | Uint8Array)[];

/** The objects of a file, numbered in the order they are reserved. The same calls give the same bytes: nothing here looks at a clock or a machine. */
export class PdfObjects {
  private readonly bodies: (ObjectBody | undefined)[] = [];

  /** A number for an object that is filled later, so that others can refer to it. */
  reserve(): number {
    this.bodies.push(undefined);
    return this.bodies.length;
  }

  set(id: number, body: ObjectBody): void {
    this.bodies[id - 1] = body;
  }

  add(body: ObjectBody): number {
    const id = this.reserve();
    this.set(id, body);
    return id;
  }

  /** The whole file, with the catalogue and the properties of the document. */
  file(root: number, info: number): Uint8Array {
    const parts: Uint8Array[] = [];
    let length = 0;
    const push = (part: string | Uint8Array): void => {
      const bytes = typeof part === "string" ? ascii(part) : part;
      parts.push(bytes);
      length += bytes.length;
    };
    // The second line holds four bytes above 127, so that tools treat the file as binary.
    push("%PDF-1.7\n%");
    push(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const offsets: number[] = [];
    this.bodies.forEach((body, i) => {
      if (body === undefined) throw new Error(`PDF object ${i + 1} was reserved and never written.`);
      offsets.push(length);
      push(`${i + 1} 0 obj\n`);
      if (typeof body === "string") push(body);
      else body.forEach(push);
      push("\nendobj\n");
    });
    const xref = length;
    push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
    push(offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join(""));
    push(`trailer\n<< /Size ${offsets.length + 1} /Root ${root} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(length);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }
}
