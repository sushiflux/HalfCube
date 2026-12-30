// A sheet as an SVG file in true size: width and height in mm, the viewBox in mm of paper, letters as outlines, pictures inside the file. The file holds no script,
// no style, no link to anything outside and no character of the drawing; the same input gives the same bytes. The exact words it may consist of are checked by
// check.ts, which the desktop program applies before it writes the file: a change here has its counterpart there.
import { num } from "../pdf/syntax.ts";
import { base64 } from "../png/encode.ts";
import { PdfError, sheetShapes, type ShapeOptions, type SheetArtInput, type SheetShape, type SheetShapes } from "./shapes.ts";
import { MAX_SVG_BYTES, SVG_GROUP, svgHead, SVG_TAIL } from "./check.ts";

export { PdfError };

export interface SheetSvg {
  readonly bytes: Uint8Array;
  readonly missingSigns: readonly string[];
  readonly missingPictures: readonly string[];
}

export class SvgTooLarge extends Error {
  constructor() {
    super(`The SVG file would be larger than ${MAX_SVG_BYTES} bytes.`);
    this.name = "SvgTooLarge";
  }
}

function element(shape: SheetShape): string {
  switch (shape.kind) {
    case "fill":
      return `<path fill="#000" stroke="none" d="${shape.d}"/>`;
    case "stroke": {
      const cap = shape.cap === "butt" ? ' stroke-linecap="butt"' : "";
      const join = shape.join === "miter" ? ' stroke-linejoin="miter"' : "";
      const dash = shape.dash ? ` stroke-dasharray="${shape.dash.map(num).join(" ")}"` : "";
      return `<path stroke-width="${num(shape.width)}"${cap}${join}${dash} d="${shape.d}"/>`;
    }
    case "image":
      return `<image x="${num(shape.x)}" y="${num(shape.y)}" width="${num(shape.width)}" height="${num(shape.height)}" preserveAspectRatio="none" href="data:image/${shape.image.type};base64,${base64(shape.image.bytes)}"/>`;
  }
}

export function svgText(art: SheetShapes): string {
  const lines: string[] = [svgHead(num(art.width), num(art.height)), `<rect width="${num(art.width)}" height="${num(art.height)}" fill="#fff"/>`, SVG_GROUP];
  let length = 0;
  for (const shape of art.shapes) {
    const line = element(shape);
    // Everything is ASCII, so letters are bytes.
    if ((length += line.length) > MAX_SVG_BYTES) throw new SvgTooLarge();
    lines.push(line);
  }
  lines.push(SVG_TAIL);
  return lines.join("\n");
}

/** Throws a PdfError for a sheet that is still being calculated or holds something that is no drawing, SvgTooLarge for more than the program saves. */
export function writeSheetSvg(input: SheetArtInput, options: ShapeOptions = {}): SheetSvg {
  const art = sheetShapes(input, options);
  const bytes = new TextEncoder().encode(svgText(art));
  if (bytes.length > MAX_SVG_BYTES) throw new SvgTooLarge();
  return { bytes, missingSigns: art.missingSigns, missingPictures: art.missingPictures };
}
