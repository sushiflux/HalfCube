// The part of fontkit 3.0.0 the program uses (the package ships no types). Only what fonts/outline.ts calls is declared.
declare module "fontkit" {
  export interface PathCommand {
    command: "moveTo" | "lineTo" | "quadraticCurveTo" | "bezierCurveTo" | "closePath";
    args: number[];
  }
  export interface Glyph {
    id: number;
    path: { commands: PathCommand[] };
  }
  export interface GlyphPosition {
    xAdvance: number;
    yAdvance: number;
    xOffset: number;
    yOffset: number;
  }
  export interface GlyphRun {
    glyphs: Glyph[];
    positions: GlyphPosition[];
  }
  export interface VariationAxis {
    name: string;
    min: number;
    default: number;
    max: number;
  }
  export interface Font {
    unitsPerEm: number;
    /** The height of the capital letters in font units (the OS/2 table). */
    capHeight: number;
    variationAxes: Record<string, VariationAxis>;
    getVariation(settings: Record<string, number>): Font;
    layout(text: string): GlyphRun;
    hasGlyphForCodePoint(codePoint: number): boolean;
  }
  export function create(buffer: Uint8Array): Font;
}
