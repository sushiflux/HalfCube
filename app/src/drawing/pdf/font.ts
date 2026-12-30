// The letters of a sheet: how a line of text is laid out, how wide it is, and the part of the font that goes into a file. The width of a text on the screen, in the
// layout and in the PDF comes from here, so the three cannot differ. One letter follows the other by its own width, without kerning or ligatures.
//
// The part of the font is built from the outlines as they are at the wanted weight (the shipped file is a variable font), as a small TrueType font holding only
// the letters that are used.
import * as fontkit from "fontkit";
import type { MeasureText, PdfInput } from "../types.ts";
import { signAdvance } from "./signs.ts";
import { hex4, PdfError, utf16Hex } from "./syntax.ts";

/** The weights of the sheet on the axis of the variable font. The screen uses the same ones. */
export const SHEET_FONT_WEIGHTS = { regular: 450, bold: 600 } as const;

/** Glyph ids are two bytes in the file. */
const MAX_GLYPHS = 65000;

/** glyph: a letter of the font; sign: drawn as lines (signs.ts); space: room without a letter; missing: no font has it, a crossed box stands for it. */
export interface SheetItem {
  readonly code: number;
  readonly kind: "glyph" | "sign" | "space" | "missing";
  /** In font units. */
  readonly advance: number;
}

export interface SheetFont {
  readonly unitsPerEm: number;
  readonly capHeight: number;
  readonly ascent: number;
  readonly descent: number;
  item(code: number): SheetItem;
  glyph(code: number): fontkit.Glyph;
}

/** The share of the height of the capitals the box for a missing sign takes. */
const MISSING_ADVANCE = 0.62;

function open(bytes: Uint8Array, weight: number): SheetFont {
  const base = fontkit.create(bytes);
  const font = base.variationAxes.wght ? base.getVariation({ wght: weight }) : base;
  const items = new Map<number, SheetItem>();
  const make = (code: number): SheetItem => {
    const char = String.fromCodePoint(code);
    const sign = signAdvance(char);
    if (sign !== undefined) return { code, kind: "sign", advance: Math.round(sign * font.capHeight) };
    if (font.hasGlyphForCodePoint(code) && code >= 0x20 && !(code >= 0x7f && code <= 0x9f)) return { code, kind: "glyph", advance: Math.round(font.glyphForCodePoint(code).advanceWidth) };
    // Spaces the font lacks (the narrow one of French numbers), tabs and line breaks show nothing either way.
    if (/[\s\u00a0]/u.test(char)) return { code, kind: "space", advance: Math.round(font.glyphForCodePoint(0x20).advanceWidth * (code === 0x202f || code === 0x2009 ? 0.8 : 1)) };
    return { code, kind: "missing", advance: Math.round(MISSING_ADVANCE * font.capHeight) };
  };
  return {
    unitsPerEm: font.unitsPerEm,
    capHeight: font.capHeight,
    ascent: font.ascent,
    descent: font.descent,
    item(code) {
      let item = items.get(code);
      if (!item) items.set(code, (item = make(code)));
      return item;
    },
    glyph: (code) => font.glyphForCodePoint(code),
  };
}

const opened = new WeakMap<Uint8Array, Map<number, SheetFont>>();

/** The font of one weight; kept for as long as its bytes are. */
export function sheetFont(bytes: Uint8Array, bold: boolean): SheetFont {
  const weight = bold ? SHEET_FONT_WEIGHTS.bold : SHEET_FONT_WEIGHTS.regular;
  let weights = opened.get(bytes);
  if (!weights) opened.set(bytes, (weights = new Map()));
  let font = weights.get(weight);
  if (!font) weights.set(weight, (font = open(bytes, weight)));
  return font;
}

/** The letters of a text and its width in font units. */
export function layoutSheetText(font: SheetFont, text: string): { items: SheetItem[]; width: number } {
  const items: SheetItem[] = [];
  let width = 0;
  for (const char of text.normalize("NFC")) {
    const item = font.item(char.codePointAt(0)!);
    items.push(item);
    width += item.advance;
  }
  return { items, width };
}

/** The width of texts on a sheet (types.ts, MeasureText), from the glyphs of the fonts that also go into the PDF. */
export function textMeasure(fonts: PdfInput["fonts"]): MeasureText {
  return (text, height, bold) => {
    const font = sheetFont(bold ? fonts.bold : fonts.regular, bold);
    return (layoutSheetText(font, text).width * height) / font.capHeight;
  };
}

// ------------------------------------------------------------------------------------------------ the part of the font for a file

interface Point {
  readonly x: number;
  readonly y: number;
  readonly on: boolean;
}

/** The outline of a glyph as TrueType stores it: contours of points on and off the curve, in whole font units. */
function contoursOf(glyph: fontkit.Glyph): Point[][] {
  const contours: Point[][] = [];
  let contour: Point[] = [];
  const point = (x: number, y: number, on: boolean): Point => ({ x: Math.round(x), y: Math.round(y), on });
  const end = (): void => {
    const first = contour[0];
    const last = contour[contour.length - 1];
    // The contour closes by itself; a last point on the first one would be a segment of no length.
    if (contour.length > 1 && first!.on && last!.on && first!.x === last!.x && first!.y === last!.y) contour.pop();
    if (contour.length > 1) contours.push(contour);
    contour = [];
  };
  for (const { command, args: a } of glyph.path.commands) {
    if (command === "moveTo") {
      end();
      contour.push(point(a[0]!, a[1]!, true));
    } else if (command === "lineTo") contour.push(point(a[0]!, a[1]!, true));
    else if (command === "quadraticCurveTo") contour.push(point(a[0]!, a[1]!, false), point(a[2]!, a[3]!, true));
    else if (command === "closePath") end();
    else throw new Error("The font of the sheet has no TrueType outlines.");
  }
  end();
  return contours;
}

class Bytes {
  private readonly out: number[] = [];
  get length(): number {
    return this.out.length;
  }
  u8(v: number): void {
    this.out.push(v & 0xff);
  }
  u16(v: number): void {
    this.u8(v >> 8);
    this.u8(v);
  }
  u32(v: number): void {
    this.u16(v >>> 16);
    this.u16(v);
  }
  pad(): void {
    while (this.out.length % 4 !== 0) this.u8(0);
  }
  done(): Uint8Array {
    return Uint8Array.from(this.out);
  }
}

interface SubsetGlyph {
  readonly item: SheetItem;
  readonly contours: Point[][];
}

export interface BuiltFont {
  /** The TrueType file. */
  readonly file: Uint8Array;
  /** Advance widths by glyph id, in thousandths of the em. */
  readonly widths: number[];
  /** xMin, yMin, xMax, yMax in thousandths of the em. */
  readonly box: readonly [number, number, number, number];
  /** The CMap that says which characters the glyph ids stand for, so the text can be searched and copied. */
  readonly toUnicode: string;
}

/** The letters one file uses of one weight, numbered in the order they first appear. Glyph 0 is empty and stands for nothing. */
export class FontSubset {
  readonly font: SheetFont;
  private readonly glyphs: SubsetGlyph[] = [];
  private readonly ids = new Map<number, number>();

  constructor(font: SheetFont) {
    this.font = font;
  }

  /** The glyph id of a letter. A sign that is drawn, a space and a missing sign get an empty glyph, which keeps them in the text. */
  use(item: SheetItem): number {
    let id = this.ids.get(item.code);
    if (id === undefined) {
      if (this.glyphs.length >= MAX_GLYPHS) throw new PdfError("badScene", "The sheet uses more different characters than a font can hold.");
      this.glyphs.push({ item, contours: item.kind === "glyph" ? contoursOf(this.font.glyph(item.code)) : [] });
      id = this.glyphs.length;
      this.ids.set(item.code, id);
    }
    return id;
  }

  build(): BuiltFont {
    const { unitsPerEm } = this.font;
    const advances = [0, ...this.glyphs.map((g) => g.item.advance)];
    const all = [[] as Point[][], ...this.glyphs.map((g) => g.contours)];
    const glyf = new Bytes();
    const loca = new Bytes();
    const hmtx = new Bytes();
    const box = [0, 0, 0, 0] as [number, number, number, number];
    let maxPoints = 0;
    let maxContours = 0;
    let minRight = 0;
    all.forEach((contours, id) => {
      loca.u32(glyf.length);
      const points = contours.flat();
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const bounds = points.length === 0 ? [0, 0, 0, 0] : [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      hmtx.u16(advances[id]!);
      hmtx.u16(bounds[0]!);
      if (points.length === 0) return;
      maxPoints = Math.max(maxPoints, points.length);
      maxContours = Math.max(maxContours, contours.length);
      minRight = Math.min(minRight, advances[id]! - bounds[2]!);
      for (let i = 0; i < 2; i++) box[i] = Math.min(box[i]!, bounds[i]!);
      for (let i = 2; i < 4; i++) box[i] = Math.max(box[i]!, bounds[i]!);
      glyf.u16(contours.length);
      bounds.forEach((b) => glyf.u16(b));
      let last = -1;
      for (const contour of contours) glyf.u16((last += contour.length));
      glyf.u16(0); // no instructions
      // Every coordinate as two bytes; the first flag says that contours may overlap, as those of a variable font do.
      points.forEach((p, i) => glyf.u8((p.on ? 1 : 0) | (i === 0 ? 0x40 : 0)));
      let x = 0;
      for (const p of points) {
        glyf.u16(p.x - x);
        x = p.x;
      }
      let y = 0;
      for (const p of points) {
        glyf.u16(p.y - y);
        y = p.y;
      }
      glyf.pad();
    });
    loca.u32(glyf.length);
    const count = all.length;

    const head = new Bytes();
    for (const v of [0x00010000, 0x00010000, 0, 0x5f0f3cf5]) head.u32(v);
    head.u16(0x0003);
    head.u16(unitsPerEm);
    for (let i = 0; i < 4; i++) head.u32(0); // created and modified: no time in the file
    box.forEach((b) => head.u16(b));
    for (const v of [0, 8, 2, 1, 0]) head.u16(v); // style, smallest size, direction, long offsets, format

    const hhea = new Bytes();
    hhea.u32(0x00010000);
    for (const v of [this.font.ascent, this.font.descent, 0, Math.max(...advances), box[0], minRight, box[2], 1, 0, 0, 0, 0, 0, 0, 0, count]) hhea.u16(v);

    const maxp = new Bytes();
    maxp.u32(0x00010000);
    for (const v of [count, maxPoints, maxContours, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0]) maxp.u16(v);

    const thousandth = (v: number): number => Math.round((v * 1000) / unitsPerEm);
    return {
      file: trueType([
        ["glyf", glyf.done()],
        ["head", head.done()],
        ["hhea", hhea.done()],
        ["hmtx", hmtx.done()],
        ["loca", loca.done()],
        ["maxp", maxp.done()],
      ]),
      widths: advances.map((a) => (a * 1000) / unitsPerEm),
      box: [thousandth(box[0]), thousandth(box[1]), thousandth(box[2]), thousandth(box[3])],
      toUnicode: cmap(this.glyphs.map((g) => g.item.code)),
    };
  }
}

function checksum(table: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < table.length; i += 4) sum = (sum + (((table[i] ?? 0) << 24) | ((table[i + 1] ?? 0) << 16) | ((table[i + 2] ?? 0) << 8) | (table[i + 3] ?? 0))) >>> 0;
  return sum;
}

/** `tables` sorted by name. */
function trueType(tables: readonly (readonly [string, Uint8Array])[]): Uint8Array {
  const directory = new Bytes();
  const power = 2 ** Math.floor(Math.log2(tables.length));
  directory.u32(0x00010000);
  for (const v of [tables.length, power * 16, Math.log2(power), tables.length * 16 - power * 16]) directory.u16(v);
  let offset = 12 + 16 * tables.length;
  let headAt = 0;
  for (const [name, table] of tables) {
    for (let i = 0; i < 4; i++) directory.u8(name.charCodeAt(i));
    directory.u32(checksum(table));
    directory.u32(offset);
    directory.u32(table.length);
    if (name === "head") headAt = offset;
    offset += (table.length + 3) & ~3;
  }
  const out = new Uint8Array(offset);
  out.set(directory.done(), 0);
  let at = 12 + 16 * tables.length;
  for (const [, table] of tables) {
    out.set(table, at);
    at += (table.length + 3) & ~3;
  }
  // The head table carries the check over the whole file.
  new DataView(out.buffer).setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}

/** `codes[i]` belongs to glyph id i + 1. A block of a CMap holds at most 100 lines. */
function cmap(codes: readonly number[]): string {
  const blocks: string[] = [];
  for (let from = 0; from < codes.length; from += 100) {
    const lines = codes.slice(from, from + 100).map((code, i) => `<${hex4(from + i + 1)}> <${utf16Hex(code)}>`);
    blocks.push(`${lines.length} beginbfchar\n${lines.join("\n")}\nendbfchar\n`);
  }
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${blocks.join("")}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
}
