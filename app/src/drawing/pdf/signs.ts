// The signs for a diameter and a square. The shipped font has neither, so whoever draws a sheet draws them as lines; the screen and the PDF both take them from
// here, so they look the same and take the same room in a line of text.
import type { FlatCurve } from "../curves.ts";

export const SHEET_SIGNS = ["\u2300", "\u25a1"] as const;

export interface SheetSign {
  /** The room it takes in the line, in parts of the height of the capitals. */
  readonly advance: number;
  /** Width of its lines in mm. */
  readonly stroke: number;
  /** In mm from the start of the sign on the base line, x along the line, y down (above the base line is negative). */
  readonly curves: readonly FlatCurve[];
}

const ADVANCE: Readonly<Record<string, number>> = { "\u2300": 0.96, "\u25a1": 0.92 };

export const signAdvance = (char: string): number | undefined => ADVANCE[char];

/** `height`: that of the capitals in mm. Undefined for any other character. */
export function sheetSign(char: string, height: number, bold: boolean): SheetSign | undefined {
  const advance = ADVANCE[char];
  if (advance === undefined) return undefined;
  const h = height;
  // The stems of the letters beside them are this thick.
  const stroke = (bold ? 0.17 : 0.13) * h;
  const p = (x: number, y: number) => ({ x: x * h, y: -y * h });
  if (char === "\u2300") {
    return {
      advance,
      stroke,
      curves: [
        { kind: "circle", center: p(0.48, 0.5), radius: 0.36 * h },
        { kind: "line", start: p(0.17, -0.03), end: p(0.79, 1.03) },
      ],
    };
  }
  const corners = [p(0.1, 0.08), p(0.82, 0.08), p(0.82, 0.8), p(0.1, 0.8)];
  return { advance, stroke, curves: corners.map((start, i): FlatCurve => ({ kind: "line", start, end: corners[(i + 1) % 4]! })) };
}
