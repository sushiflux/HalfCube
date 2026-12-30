// The boxes of tolerance frames and datum letters and the surface sign with its text, each at a given place of the paper.
import type { DrawingFrameSymbol, DrawingSurfaceSymbol } from "../../engine/generated/protocol.ts";
import type { FlatPoint } from "../curves.ts";
import { boxCurves, fill, lineCurve, stroke, text } from "../marks.ts";
import { TEXT_HEIGHT } from "../paper.ts";
import type { DimensionFormat } from "../tolerance.ts";
import type { MeasureText, SceneBox, SceneMark, SceneOwner } from "../types.ts";
import { SIGN_WIDTH, SURFACE_HIGH, SURFACE_LEFT, SURFACE_TEXT_AT, SURFACE_TEXT_DOWN, surfaceSign, toleranceSign } from "./glyphs.ts";
import { frameValue, surfaceText } from "./words.ts";

/** A frame and a datum box are two letters high. */
export const BOX_HEIGHT = 2 * TEXT_HEIGHT;
/** Room left and right of a word in its compartment. */
const PAD = 1.2;

export interface Block {
  readonly width: number;
  readonly height: number;
  /** The marks with the upper left corner of the block at (x, y). */
  readonly at: (x: number, y: number) => SceneMark[];
}

const compartment = (word: string, measure: MeasureText): number => Math.max(BOX_HEIGHT, measure(word, TEXT_HEIGHT, false) + 2 * PAD);
/** The base line of a word in the middle of a box. */
const baseOf = (top: number): number => top + (BOX_HEIGHT + TEXT_HEIGHT) / 2;

/** Sign, value and up to three datums in their order, each in its compartment. */
export function frameBlock(owner: SceneOwner, symbol: DrawingFrameSymbol, measure: MeasureText, format: DimensionFormat): Block {
  const words = [frameValue(symbol, format), ...(symbol.datums ?? [])];
  const widths = words.map((w) => compartment(w, measure));
  const width = BOX_HEIGHT + widths.reduce((a, b) => a + b, 0);
  return {
    width,
    height: BOX_HEIGHT,
    at: (x, y) => {
      const sign = toleranceSign(symbol.sign, x + BOX_HEIGHT / 2, y + BOX_HEIGHT / 2);
      const curves = [...boxCurves({ x, y, width, height: BOX_HEIGHT })];
      const marks: SceneMark[] = [];
      let left = x + BOX_HEIGHT;
      words.forEach((word, i) => {
        curves.push(lineCurve(left, y, left, y + BOX_HEIGHT));
        marks.push(text(owner, word, left + widths[i]! / 2, baseOf(y), { anchor: "middle" }));
        left += widths[i]!;
      });
      return [stroke(owner, curves), stroke(owner, sign.curves, SIGN_WIDTH), ...sign.fills.map((points) => fill(owner, points)), ...marks];
    },
  };
}

export function datumBlock(owner: SceneOwner, letter: string, measure: MeasureText): Block {
  const width = compartment(letter, measure);
  return {
    width,
    height: BOX_HEIGHT,
    at: (x, y) => [stroke(owner, boxCurves({ x, y, width, height: BOX_HEIGHT })), text(owner, letter, x + width / 2, baseOf(y), { anchor: "middle" })],
  };
}

/** The surface sign as it stands with its tip at `tip`, and the room it takes with its text. */
export function surfaceAt(owner: SceneOwner, symbol: DrawingSurfaceSymbol, tip: FlatPoint, measure: MeasureText, decimalComma: boolean): { marks: SceneMark[]; box: SceneBox } {
  const word = surfaceText(symbol, decimalComma);
  const width = measure(word, TEXT_HEIGHT, false);
  const marks: SceneMark[] = [
    stroke(owner, surfaceSign(tip.x, tip.y, symbol, width), SIGN_WIDTH),
    text(owner, word, tip.x + SURFACE_TEXT_AT, tip.y - SURFACE_HIGH + SURFACE_TEXT_DOWN),
  ];
  const right = Math.max(SURFACE_TEXT_AT + width + 0.8, SURFACE_HIGH / Math.sqrt(3));
  return { marks, box: { x: tip.x - SURFACE_LEFT, y: tip.y - SURFACE_HIGH, width: SURFACE_LEFT + right, height: SURFACE_HIGH } };
}
