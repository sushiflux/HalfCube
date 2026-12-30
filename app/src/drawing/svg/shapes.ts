// A scene as plain shapes in mm of paper: paths, filled outlines and pictures. The SVG file and the PNG picture are both painted from this list, so they cannot differ
// from each other. The curves go through the same path writer as the PDF, and the letters are the outlines of the same font at the same places.
//
// No character of the drawing gets into a shape: every letter is turned into its outline. Nothing here reads a file or touches the page.
import { unzlibSync } from "fflate";
import type { FlatCurve } from "../curves.ts";
import { PathWriter } from "../pdf/path.ts";
import { readPicture } from "../pdf/picture.ts";
import { layoutSheetText, sheetFont, type SheetFont } from "../pdf/font.ts";
import { sheetSign } from "../pdf/signs.ts";
import { num, PdfError } from "../pdf/syntax.ts";
import { checkMark } from "../pdf/write.ts";
import type { PdfInput, SceneImage, SceneMark, SceneRaster, SceneStroke, SceneText, SheetScene } from "../types.ts";
import { pngBytes } from "../png/encode.ts";
import { rasterName, rasterPng } from "../png/filling.ts";

export { PdfError };

/** What a file or picture of a sheet is made from. */
export type SheetArtInput = Pick<PdfInput, "scene" | "fonts" | "picture" | "shade">;

export interface ShapeBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The bytes of a picture as they may leave the program: without anything a photo or a program wrote into its file besides the picture. */
export interface ShapeImage {
  /** Tells the pictures of a sheet apart: the checksum of a file, or the name of the filling of a view. */
  readonly checksum: string;
  readonly type: "png" | "jpeg";
  readonly bytes: Uint8Array;
}

export type SheetShape =
  | {
      readonly kind: "stroke";
      /** Path data: M, L, C, Q and Z with absolute places in mm. */
      readonly d: string;
      readonly width: number;
      /** Absent: a full line. */
      readonly dash?: readonly number[];
      readonly cap: "round" | "butt";
      readonly join: "round" | "miter";
      readonly box: ShapeBox;
    }
  | { readonly kind: "fill"; readonly d: string; readonly box: ShapeBox }
  | { readonly kind: "image"; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly image: ShapeImage; readonly box: ShapeBox };

export interface SheetShapes {
  /** The paper in mm. */
  readonly width: number;
  readonly height: number;
  /** From the back to the front, without the white paper. */
  readonly shapes: readonly SheetShape[];
  /** Characters no font of the program has; each stands in the sheet as a crossed box. */
  readonly missingSigns: readonly string[];
  /** Checksums of pictures that are not there or cannot be read; the sheet is written without them. */
  readonly missingPictures: readonly string[];
}

export interface ShapeOptions {
  /** The line of 50 mm at the lower edge that shows whether a print is in true size. On unless false. */
  readonly checkMark?: boolean;
}

/** The same limit as for a page of the PDF. */
export const MAX_SHEET_MM = 5000;

export function refuseUnfinished(scene: SheetScene): void {
  if (scene.pending) throw new PdfError("pending", "The sheet is still being calculated.");
  if (!(scene.width > 0 && scene.width <= MAX_SHEET_MM && scene.height > 0 && scene.height <= MAX_SHEET_MM)) throw new PdfError("badScene", `The paper is ${scene.width} x ${scene.height} mm.`);
}

type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];
const SAME: Matrix = [1, 0, 0, 1, 0, 0];

/** Collects path data and the box around all its points (the control points of a curve hold it). */
class Data {
  private readonly parts: string[] = [];
  private x0 = Infinity;
  private y0 = Infinity;
  private x1 = -Infinity;
  private y1 = -Infinity;

  add(command: "M" | "L" | "C" | "Q" | "Z", points: readonly number[], matrix: Matrix = SAME): void {
    const [a, b, c, d, e, f] = matrix;
    const out: string[] = [];
    for (let i = 0; i + 1 < points.length; i += 2) {
      const x = a * points[i]! + c * points[i + 1]! + e;
      const y = b * points[i]! + d * points[i + 1]! + f;
      out.push(`${num(x)} ${num(y)}`);
      this.x0 = Math.min(this.x0, x);
      this.y0 = Math.min(this.y0, y);
      this.x1 = Math.max(this.x1, x);
      this.y1 = Math.max(this.y1, y);
    }
    this.parts.push(`${command}${out.join(" ")}`);
  }

  get empty(): boolean {
    return this.x1 < this.x0;
  }

  get d(): string {
    return this.parts.join("");
  }

  box(margin = 0): ShapeBox {
    return { x0: this.x0 - margin, y0: this.y0 - margin, x1: this.x1 + margin, y1: this.y1 + margin };
  }
}

const OPERATORS = { m: "M", l: "L", c: "C", h: "Z" } as const;

/** The curves as path data, and the points that are curves of their own. */
function pathOf(curves: readonly FlatCurve[], matrix?: Matrix): { data: Data; dots: readonly { readonly x: number; readonly y: number }[] } {
  const ops: string[] = [];
  const writer = new PathWriter(ops);
  for (const curve of curves) writer.add(curve);
  writer.close();
  const data = new Data();
  for (const op of ops) {
    const words = op.split(" ");
    const command = OPERATORS[words.pop() as keyof typeof OPERATORS];
    data.add(command, words.map(Number), matrix);
  }
  return { data, dots: writer.dots };
}

/** A filled circle. */
function disc(x: number, y: number, r: number): SheetShape {
  const data = new Data();
  const k = r * 0.5522847498307936;
  data.add("M", [x + r, y]);
  data.add("C", [x + r, y + k, x + k, y + r, x, y + r]);
  data.add("C", [x - k, y + r, x - r, y + k, x - r, y]);
  data.add("C", [x - r, y - k, x - k, y - r, x, y - r]);
  data.add("C", [x + k, y - r, x + r, y - k, x + r, y]);
  data.add("Z", []);
  return { kind: "fill", d: data.d, box: data.box() };
}

function strokeShapes(mark: SceneStroke, shapes: SheetShape[]): void {
  if (!(mark.width > 0) || !Number.isFinite(mark.width)) throw new PdfError("badScene", `A line of the sheet is ${mark.width} mm wide.`);
  const dash = mark.dash && mark.dash.length > 0 ? mark.dash : undefined;
  if (dash && !(dash.every((d) => d >= 0 && Number.isFinite(d)) && dash.some((d) => d > 0))) throw new PdfError("badScene", "A dash pattern of the sheet has no length.");
  const { data, dots } = pathOf(mark.curves);
  // Solid lines end round, so two that meet at a corner leave no notch; dashes end flat, so they are as long as the pattern says.
  if (!data.empty) shapes.push({ kind: "stroke", d: data.d, width: mark.width, ...(dash ? { dash } : {}), cap: dash ? "butt" : "round", join: "round", box: data.box(mark.width) });
  for (const dot of dots) shapes.push(disc(dot.x, dot.y, mark.width / 2));
}

/** The outline of one letter; `matrix` takes font units (y up) to mm of paper. Undefined: the letter shows nothing. */
function glyphShape(font: SheetFont, code: number, matrix: Matrix): SheetShape | undefined {
  const data = new Data();
  for (const { command, args } of font.glyph(code).path.commands) {
    // Whole font units, as the font in the PDF holds them.
    const points = args.map(Math.round);
    if (command === "moveTo") data.add("M", points, matrix);
    else if (command === "lineTo") data.add("L", points, matrix);
    else if (command === "quadraticCurveTo") data.add("Q", points, matrix);
    else if (command === "closePath") data.add("Z", []);
    else throw new PdfError("badScene", "The font of the sheet has no TrueType outlines.");
  }
  return data.empty ? undefined : { kind: "fill", d: data.d, box: data.box() };
}

function textShapes(mark: SceneText, fonts: SheetArtInput["fonts"], shapes: SheetShape[], missingSigns: Set<string>): void {
  const { bold, at, height, upright } = mark;
  if (!(height > 0) || !Number.isFinite(height)) throw new PdfError("badScene", `A text of the sheet is ${height} mm high.`);
  const font = sheetFont(bold ? fonts.bold : fonts.regular, bold);
  const { items, width } = layoutSheetText(font, mark.text);
  const s = height / font.capHeight;
  // Where the line starts, measured along the base line from `at`.
  let along = mark.anchor === "start" ? 0 : -width * s * (mark.anchor === "middle" ? 0.5 : 1);
  for (const item of items) {
    if (item.kind === "glyph") {
      // Upright text reads from below to above.
      const matrix: Matrix = upright ? [0, -s, -s, 0, at.x, at.y - along] : [s, 0, 0, -s, at.x + along, at.y];
      const shape = glyphShape(font, item.code, matrix);
      if (shape) shapes.push(shape);
    } else if (item.kind === "sign" || item.kind === "missing") {
      // Inside: x along the base line, y down, as sheetSign gives it.
      const frame: Matrix = upright ? [0, -1, 1, 0, at.x, at.y - along] : [1, 0, 0, 1, at.x + along, at.y];
      const char = String.fromCodePoint(item.code);
      const sign = item.kind === "sign" ? sheetSign(char, height, bold) : undefined;
      if (sign) {
        const { data } = pathOf(sign.curves, frame);
        shapes.push({ kind: "stroke", d: data.d, width: sign.stroke, cap: "butt", join: "miter", box: data.box(sign.stroke * 2) });
      } else {
        missingSigns.add(char);
        const w = item.advance * s;
        const data = new Data();
        data.add("M", [0.1 * w, -height], frame);
        data.add("L", [0.9 * w, -height, 0.9 * w, 0, 0.1 * w, 0], frame);
        data.add("Z", []);
        data.add("M", [0.1 * w, 0], frame);
        data.add("L", [0.9 * w, -height], frame);
        shapes.push({ kind: "stroke", d: data.d, width: 0.08 * height, cap: "butt", join: "miter", box: data.box(0.16 * height) });
      }
    }
    along += item.advance * s;
  }
}

/** The picture as a PNG or JPEG of its own, made from what is read out of the file, not the file as it is. */
function cleanImage(checksum: string, bytes: Uint8Array): ShapeImage | undefined {
  const read = readPicture(bytes);
  if (!read) return undefined;
  if (read.filter === "DCTDecode") return { checksum, type: "jpeg", bytes: read.data };
  const colors = read.colorSpace === "DeviceGray" ? 1 : 3;
  const pixels = unzlibSync(read.data);
  if (!read.alpha) return { checksum, type: "png", bytes: pngBytes(read.width, read.height, colors === 1 ? "gray" : "rgb", pixels) };
  const alpha = unzlibSync(read.alpha);
  const joined = new Uint8Array(alpha.length * (colors + 1));
  for (let i = 0; i < alpha.length; i++) {
    joined.set(pixels.subarray(i * colors, i * colors + colors), i * (colors + 1));
    joined[i * (colors + 1) + colors] = alpha[i]!;
  }
  return { checksum, type: "png", bytes: pngBytes(read.width, read.height, colors === 1 ? "graya" : "rgba", joined) };
}

/** The shapes of a sheet, without its marks that are only for the screen. Refuses a sheet that is still being calculated. */
export function sheetShapes(input: SheetArtInput, options: ShapeOptions = {}): SheetShapes {
  const { scene, fonts } = input;
  refuseUnfinished(scene);
  const shapes: SheetShape[] = [];
  const missingSigns = new Set<string>();
  const missingPictures: string[] = [];
  const pictures = new Map<string, ShapeImage | null>();

  const image = (mark: SceneImage): void => {
    if (!(mark.width > 0 && mark.height > 0) || ![mark.x, mark.y, mark.width, mark.height].every(Number.isFinite)) throw new PdfError("badScene", "A picture of the sheet has no size.");
    const { checksum } = mark.picture;
    let entry = pictures.get(checksum);
    if (entry === undefined) {
      const bytes = input.picture(checksum);
      entry = (bytes && cleanImage(checksum, bytes)) ?? null;
      if (!entry) missingPictures.push(checksum);
      pictures.set(checksum, entry);
    }
    const { x, y, width, height } = mark;
    if (entry) shapes.push({ kind: "image", x, y, width, height, image: entry, box: { x0: x, y0: y, x1: x + width, y1: y + height } });
  };

  /** The filling of a view is a picture like any other from here on. */
  const raster = (mark: SceneRaster): void => {
    const name = `filling ${rasterName(mark)}`;
    let entry = pictures.get(name);
    if (!entry) pictures.set(name, (entry = { checksum: name, type: "png", bytes: rasterPng(mark, input.shade) }));
    const { x, y, width, height } = mark;
    shapes.push({ kind: "image", x, y, width, height, image: entry, box: { x0: x, y0: y, x1: x + width, y1: y + height } });
  };

  const add = (mark: SceneMark): void => {
    if (mark.screenOnly) return;
    switch (mark.kind) {
      case "stroke":
        strokeShapes(mark, shapes);
        return;
      case "fill": {
        if (mark.points.length < 3) return;
        const data = new Data();
        mark.points.forEach((p, i) => data.add(i === 0 ? "M" : "L", [p.x, p.y]));
        data.add("Z", []);
        shapes.push({ kind: "fill", d: data.d, box: data.box() });
        return;
      }
      case "text":
        textShapes(mark, fonts, shapes, missingSigns);
        return;
      case "image":
        image(mark);
        return;
      case "raster":
        raster(mark);
        return;
    }
  };

  for (const mark of scene.marks) add(mark);
  if (options.checkMark !== false) for (const mark of checkMark(scene)) add(mark);
  return { width: scene.width, height: scene.height, shapes, missingSigns: [...missingSigns], missingPictures };
}
