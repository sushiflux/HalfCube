// A scene (types.ts) as a PDF in true size: every coordinate of the file is a millimetre of the scene, lines and letters stay vectors, and the same input gives the
// same bytes. The file holds nothing but what is on the sheet, its title, the author the drawing names and the name of the program: no date, no path, no machine.
// Nothing here reads a file or touches the page; pdf.worker.ts runs it beside the window.
import { zlibSync } from "fflate";
import { branding } from "../../branding.ts";
import type { FlatPoint } from "../curves.ts";
import { packRows } from "../png/encode.ts";
import { rasterName, rasterPoints } from "../png/filling.ts";
import type { PdfInput, SceneImage, SceneMark, SceneRaster, SceneStroke, SceneText, SheetScene, WritePdf } from "../types.ts";
import { FontSubset, layoutSheetText, sheetFont, type SheetItem } from "./font.ts";
import { PathWriter } from "./path.ts";
import { readPicture, type PdfPicture } from "./picture.ts";
import { sheetSign } from "./signs.ts";
import { ascii, hex4, num, PdfError, PdfObjects, textString, type ObjectBody } from "./syntax.ts";

export { PdfError };

export interface PdfOptions {
  /** A language tag like "de" or "en-GB": the language of the document, for readers and screen readers. */
  readonly language?: string;
  /** Pages after the first one, sharing its fonts and pictures. */
  readonly furtherSheets?: readonly SheetScene[];
  /** The line of 50 mm at the lower edge that shows whether a print is in true size. On unless false. */
  readonly checkMark?: boolean;
}

export interface SheetPdf {
  readonly bytes: Uint8Array;
  /** Characters no font of the program has; each stands in the sheet as a crossed box (the text itself keeps the character). */
  readonly missingSigns: readonly string[];
  /** Checksums of pictures that are not there or cannot be read; the sheet is written without them. */
  readonly missingPictures: readonly string[];
}

const POINTS_PER_MM = 72 / 25.4;
/** A page may be 14 400 points wide at most. */
const MAX_PAGE_MM = 5000;
const CHECK_MARK_MM = 50;

/**
 * A line of 50 mm with its ends marked and its length written beside it, in the margin below the frame. Where the numbers of the fields stand there, it stands upright in
 * the wider margin on the left. None on a page that says it wants none.
 */
export function checkMark({ width, height, marks, noCheckLine }: Pick<SheetScene, "width" | "height" | "marks" | "noCheckLine">): SceneMark[] {
  if (noCheckLine) return [];
  const upright = marks.some((m) => m.kind === "text" && m.owner.kind === "frame" && m.at.y > height - 10);
  if (width < (upright ? 40 : 100) || height < (upright ? 100 : 40)) return [];
  const owner = { kind: "frame" } as const;
  /** `far` along the line, `beside` to its lower side as one reads it. */
  const at = (far: number, beside: number) => (upright ? { x: 8 + beside, y: height - 20 - far } : { x: 20 + far, y: height - 5 + beside });
  const stroke = (start: FlatPoint, end: FlatPoint): SceneMark => ({ kind: "stroke", owner, width: 0.25, curves: [{ kind: "line", start, end }] });
  return [
    stroke(at(0, -1.25), at(0, 1.25)),
    stroke(at(0, 0), at(CHECK_MARK_MM, 0)),
    stroke(at(CHECK_MARK_MM, -1.25), at(CHECK_MARK_MM, 1.25)),
    { kind: "text", owner, text: `${CHECK_MARK_MM} mm`, at: at(CHECK_MARK_MM + 2, 1.25), height: 2.5, anchor: "start", bold: false, ...(upright ? { upright } : {}) },
  ];
}

const stream = (dictionary: string, data: Uint8Array): ObjectBody => [`<< ${dictionary}${dictionary ? " " : ""}/Length ${data.length} >>\nstream\n`, data, "\nendstream"];
const packed = (dictionary: string, data: Uint8Array): ObjectBody => stream(`${dictionary}${dictionary ? " " : ""}/Filter /FlateDecode`, zlibSync(data, { level: 6 }));

const FONTS = [
  { resource: "F1", bold: false, name: "HCDREG+Geist-Regular", stem: 90 },
  { resource: "F2", bold: true, name: "HCDBLD+Geist-SemiBold", stem: 120 },
] as const;

/** What the pages share: the letters used of each weight and the pictures. */
class Shared {
  readonly input: PdfInput;
  readonly objects = new PdfObjects();
  readonly fonts = new Map<boolean, { readonly id: number; readonly subset: FontSubset }>();
  readonly pictures = new Map<string, { readonly id: number; readonly name: string; readonly alpha: boolean } | null>();
  private readonly fillings = new Map<string, { readonly id: number; readonly name: string }>();
  readonly missingSigns = new Set<string>();
  readonly missingPictures: string[] = [];

  constructor(input: PdfInput) {
    this.input = input;
  }

  font(bold: boolean): { readonly id: number; readonly subset: FontSubset } {
    let font = this.fonts.get(bold);
    if (!font) {
      const bytes = bold ? this.input.fonts.bold : this.input.fonts.regular;
      this.fonts.set(bold, (font = { id: this.objects.reserve(), subset: new FontSubset(sheetFont(bytes, bold)) }));
    }
    return font;
  }

  picture(checksum: string): { readonly id: number; readonly name: string; readonly alpha: boolean } | null {
    let entry = this.pictures.get(checksum);
    if (entry === undefined) {
      const bytes = this.input.picture(checksum);
      const read = bytes && readPicture(bytes);
      if (read) entry = { id: this.image(read), name: `Im${this.pictures.size + 1}`, alpha: read.alpha !== undefined };
      else {
        entry = null;
        this.missingPictures.push(checksum);
      }
      this.pictures.set(checksum, entry);
    }
    return entry;
  }

  /** The filling of a view: an image in which pure white, where nothing lies, is not painted (a colour mask). */
  filling(mark: SceneRaster): { readonly id: number; readonly name: string } {
    const key = rasterName(mark);
    let entry = this.fillings.get(key);
    if (!entry) {
      const { columns, rows, rgb } = rasterPoints(mark, this.input.shade);
      const dictionary = `/Type /XObject /Subtype /Image /Width ${columns} /Height ${rows} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Mask [255 255 255 255 255 255]`;
      const predictor = `/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${columns} >>`;
      entry = { id: this.objects.add(stream(`${dictionary} ${predictor}`, packRows(rgb, columns, rows))), name: `Fi${this.fillings.size + 1}` };
      this.fillings.set(key, entry);
    }
    return entry;
  }

  private image(picture: PdfPicture): number {
    const common = `/Type /XObject /Subtype /Image /Width ${picture.width} /Height ${picture.height} /BitsPerComponent 8`;
    const mask = picture.alpha ? this.objects.add(stream(`${common} /ColorSpace /DeviceGray /Filter /FlateDecode`, picture.alpha)) : undefined;
    const decode = picture.decode ? ` /Decode ${picture.decode}` : "";
    return this.objects.add(stream(`${common} /ColorSpace /${picture.colorSpace} /Filter /${picture.filter}${decode}${mask === undefined ? "" : ` /SMask ${mask} 0 R`}`, picture.data));
  }

  /** Writes the font objects, once every page has said which letters it uses. */
  writeFonts(): void {
    for (const { bold, name, stem } of FONTS) {
      const used = this.fonts.get(bold);
      if (!used) continue;
      const { subset } = used;
      const built = subset.build();
      const file = this.objects.add(packed(`/Length1 ${built.file.length}`, built.file));
      const { unitsPerEm } = subset.font;
      const em = (v: number): string => num((v * 1000) / unitsPerEm);
      const descriptor = this.objects.add(
        `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${built.box.join(" ")}] /ItalicAngle 0 /Ascent ${em(subset.font.ascent)} /Descent ${em(subset.font.descent)} /CapHeight ${em(subset.font.capHeight)} /StemV ${stem} /FontFile2 ${file} 0 R >>`,
      );
      const descendant = this.objects.add(
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /CIDToGIDMap /Identity /W [0 [${built.widths.map(num).join(" ")}]] >>`,
      );
      const unicode = this.objects.add(packed("", ascii(built.toUnicode)));
      this.objects.set(used.id, `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${descendant} 0 R] /ToUnicode ${unicode} 0 R >>`);
    }
  }
}

/** The content of one page: the marks in the order of the scene, from the back to the front. */
class Page {
  readonly ops: string[] = [];
  readonly fonts = new Set<boolean>();
  readonly pictures = new Map<string, number>();
  transparent = false;
  private readonly shared: Shared;
  private width: number | undefined;
  private dash = "[] 0 d";
  private cap: 0 | 1 = 1;

  constructor(shared: Shared) {
    this.shared = shared;
  }

  add(mark: SceneMark): void {
    if (mark.screenOnly) return;
    switch (mark.kind) {
      case "stroke":
        this.stroke(mark);
        return;
      case "fill":
        if (mark.points.length < 3) return;
        mark.points.forEach((p, i) => this.ops.push(`${num(p.x)} ${num(p.y)} ${i === 0 ? "m" : "l"}`));
        this.ops.push("h f");
        return;
      case "text":
        this.text(mark);
        return;
      case "image":
        this.image(mark);
        return;
      case "raster":
        this.raster(mark);
        return;
    }
  }

  private stroke(mark: SceneStroke): void {
    if (!(mark.width > 0)) throw new PdfError("badScene", `A line of the sheet is ${mark.width} mm wide.`);
    const dash = mark.dash && mark.dash.length > 0 ? mark.dash : undefined;
    if (dash && !(dash.every((d) => d >= 0) && dash.some((d) => d > 0))) throw new PdfError("badScene", "A dash pattern of the sheet has no length.");
    if (mark.width !== this.width) this.ops.push(`${num((this.width = mark.width))} w`);
    const pattern = dash ? `[${dash.map(num).join(" ")}] 0 d` : "[] 0 d";
    if (pattern !== this.dash) this.ops.push((this.dash = pattern));
    // Solid lines end round, so two that meet at a corner leave no notch; dashes end flat, so they are as long as the pattern says.
    const cap = dash ? 0 : 1;
    if (cap !== this.cap) this.ops.push(`${(this.cap = cap)} J`);
    const before = this.ops.length;
    const path = new PathWriter(this.ops);
    for (const curve of mark.curves) path.add(curve);
    path.close();
    if (this.ops.length > before) this.ops.push("S");
    // A point as a curve of its own: a round dot as wide as the line.
    if (path.dots.length > 0) this.ops.push("q 1 J [] 0 d", ...path.dots.map((p) => `${num(p.x)} ${num(p.y)} m ${num(p.x)} ${num(p.y)} l S`), "Q");
  }

  private text(mark: SceneText): void {
    const { bold, at, height, upright } = mark;
    if (!(height > 0)) throw new PdfError("badScene", `A text of the sheet is ${height} mm high.`);
    const used = this.shared.font(bold);
    const { font } = used.subset;
    const { items, width } = layoutSheetText(font, mark.text);
    if (items.length === 0) return;
    this.fonts.add(bold);
    const perUnit = height / font.capHeight;
    // Where the line starts, measured along the base line from `at`.
    const start = mark.anchor === "start" ? 0 : -width * perUnit * (mark.anchor === "middle" ? 0.5 : 1);
    let codes = "";
    for (const item of items) codes += hex4(used.subset.use(item));
    // The page is flipped (y down), so the letters are flipped back; upright text reads from below to above.
    const matrix = upright ? `0 -1 -1 0 ${num(at.x)} ${num(at.y - start)}` : `1 0 0 -1 ${num(at.x + start)} ${num(at.y)}`;
    this.ops.push(`BT /F${bold ? 2 : 1} ${num(font.unitsPerEm * perUnit)} Tf ${matrix} Tm <${codes}> Tj ET`);
    let along = start;
    for (const item of items) {
      if (item.kind === "sign" || item.kind === "missing") this.drawn(item, mark, along, perUnit);
      along += item.advance * perUnit;
    }
  }

  /** A sign the font lacks, as lines, in the place its empty letter holds. */
  private drawn(item: SheetItem, mark: SceneText, along: number, perUnit: number): void {
    const { at, height, bold, upright } = mark;
    // Inside: x along the base line, y down, as sheetSign gives it.
    const frame = upright ? `0 -1 1 0 ${num(at.x)} ${num(at.y - along)}` : `1 0 0 1 ${num(at.x + along)} ${num(at.y)}`;
    // Flat ends and sharp corners: the square has corners.
    this.ops.push(`q ${frame} cm [] 0 d 0 J 0 j`);
    const char = String.fromCodePoint(item.code);
    const sign = item.kind === "sign" ? sheetSign(char, height, bold) : undefined;
    if (sign) {
      this.ops.push(`${num(sign.stroke)} w`);
      const path = new PathWriter(this.ops);
      for (const curve of sign.curves) path.add(curve);
      path.close();
      this.ops.push("S");
    } else {
      this.shared.missingSigns.add(char);
      const w = item.advance * perUnit;
      this.ops.push(`${num(0.08 * height)} w ${num(0.1 * w)} ${num(-height)} ${num(0.8 * w)} ${num(height)} re ${num(0.1 * w)} 0 m ${num(0.9 * w)} ${num(-height)} l S`);
    }
    this.ops.push("Q");
  }

  private image(mark: SceneImage): void {
    if (!(mark.width > 0 && mark.height > 0)) throw new PdfError("badScene", "A picture of the sheet has no size.");
    const entry = this.shared.picture(mark.picture.checksum);
    if (!entry) return;
    this.pictures.set(entry.name, entry.id);
    if (entry.alpha) this.transparent = true;
    this.place(mark, entry.name);
  }

  private raster(mark: SceneRaster): void {
    const entry = this.shared.filling(mark);
    this.pictures.set(entry.name, entry.id);
    this.place(mark, entry.name);
  }

  private place(box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, name: string): void {
    this.ops.push(`q ${num(box.width)} 0 0 ${num(-box.height)} ${num(box.x)} ${num(box.y + box.height)} cm /${name} Do Q`);
  }
}

const isPaper = (mm: number): boolean => mm > 0 && mm <= MAX_PAGE_MM;

export function writeSheetPdf(input: PdfInput, options: PdfOptions = {}): SheetPdf {
  const sheets = [input.scene, ...(options.furtherSheets ?? [])];
  for (const scene of sheets) {
    // The last gate: a sheet that is still being calculated must not leave the program as if it were finished.
    if (scene.pending) throw new PdfError("pending", "The sheet is still being calculated.");
    if (!isPaper(scene.width) || !isPaper(scene.height)) throw new PdfError("badScene", `The paper is ${scene.width} x ${scene.height} mm.`);
  }
  const shared = new Shared(input);
  const { objects } = shared;
  const root = objects.reserve();
  const tree = objects.reserve();
  const kids = sheets.map((scene) => {
    const page = new Page(shared);
    // Millimetres with y down, like the scene; black; round ends and corners.
    const height = num(scene.height * POINTS_PER_MM);
    page.ops.push(`${POINTS_PER_MM.toFixed(10)} 0 0 ${(-POINTS_PER_MM).toFixed(10)} 0 ${height} cm`, "0 G 0 g 1 J 1 j");
    for (const mark of scene.marks) page.add(mark);
    if (options.checkMark !== false) for (const mark of checkMark(scene)) page.add(mark);
    const content = objects.add(packed("", ascii(page.ops.join("\n"))));
    const fonts = FONTS.filter((f) => page.fonts.has(f.bold)).map((f) => `/${f.resource} ${shared.font(f.bold).id} 0 R`);
    const pictures = [...page.pictures].map(([name, id]) => `/${name} ${id} 0 R`);
    const resources = [fonts.length ? `/Font << ${fonts.join(" ")} >>` : "", pictures.length ? `/XObject << ${pictures.join(" ")} >>` : ""].join(" ");
    const group = page.transparent ? " /Group << /S /Transparency /CS /DeviceRGB >>" : "";
    return objects.add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${num(scene.width * POINTS_PER_MM)} ${height}] /Resources << ${resources} >> /Contents ${content} 0 R${group} >>`);
  });
  shared.writeFonts();
  objects.set(tree, `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`);
  // Anything that is not the shape of a language tag is left out: it would be written into the file as it is.
  const language = options.language && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(options.language) ? ` /Lang (${options.language})` : "";
  objects.set(root, `<< /Type /Catalog /Pages ${tree} 0 R${language} /ViewerPreferences << /PrintScaling /None /DisplayDocTitle true >> >>`);
  const author = input.author ? ` /Author ${textString(input.author)}` : "";
  const program = textString(branding.name);
  const info = objects.add(`<< /Title ${textString(input.title)}${author} /Creator ${program} /Producer ${program} >>`);
  return { bytes: objects.file(root, info), missingSigns: [...shared.missingSigns], missingPictures: shared.missingPictures };
}

/** The plain form of the contract. In the page use writePdfInWorker (job.ts), which does not hold the window up and says what was left out. */
export const writePdf: WritePdf = (input) => writeSheetPdf(input).bytes;
