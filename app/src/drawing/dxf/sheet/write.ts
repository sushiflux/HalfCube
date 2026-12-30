// A whole sheet as a DXF file, AutoCAD 2000 (AC1015) in ASCII, in true size of the paper: one unit is one mm. It shows what the screen and the PDF show, made of the same
// marks, on layers by what they are. Dimensions are dimensions: each carries its picture as the sheet draws it, the points it measures between and a style with the scale of
// its view, so that another program finds the true number. The same scene gives the same bytes. Pure functions.
//
// `plain`: only lines, arcs, filled triangles and simple texts, for programs that leave out dimensions, hatchings or formatted texts.
import { lengthUnitInfo, lengthUnitOf } from "../../../document/units.ts";
import { EXPORT_FORMATS } from "../../../files/export-types.ts";
import type { FlatCurve, FlatPoint } from "../../curves.ts";
import { paperView, type Segment } from "../../dimension.ts";
import { paperCurve } from "../../lines.ts";
import { ARROW_LENGTH, EXTENSION_GAP, EXTENSION_OVER, TEXT_HEIGHT } from "../../paper.ts";
import { bezierPieces } from "../../pdf/spline.ts";
import type { DimensionFormat } from "../../tolerance.ts";
import { LINE_WIDTHS, type MeasureGeometry, type SceneFill, type SceneMark, type SceneMeasure, type SceneStroke, type SceneText, type SheetScene } from "../../types.ts";
import { conicPoints, DxfError, FLATTEN_MM, positive, shapesOf, TURN, type Conic, type DxfProblem } from "../shapes.ts";
import { dimensionData, type DimensionData, type Numbers, type StyleValues } from "./dimension.ts";
import { Groups, newHandle, type FileState } from "./groups.ts";
import { areasFor, type HatchArea, type SheetHatch } from "./hatch.ts";
import { MOST_CHARS, plainText, richChunks } from "./text.ts";

/** What the lines of the sheet are, one layer each. NARROW: edges where faces run into each other and other thin lines on a view. */
export const SHEET_LAYERS = ["VISIBLE", "NARROW", "HIDDEN", "CENTER", "HATCH", "DIMENSIONS", "TEXT", "FRAME"] as const;
export type SheetLayer = (typeof SHEET_LAYERS)[number];

export interface SheetDxfOptions {
  /** Dimensions, hatchings and formatted texts as lines and simple texts. */
  readonly plain?: boolean;
  /** The cut faces of the sheet (sheetHatches). Without them their hatching is written as lines. */
  readonly hatches?: readonly SheetHatch[];
  /** How the numbers of the sheet are written, so that a dimension that is changed later is written the same way. Absent: in mm with a decimal point. */
  readonly format?: DimensionFormat;
}

export interface SheetDxf {
  readonly ok: true;
  readonly bytes: Uint8Array;
  /** How many dimensions are written as dimensions. */
  readonly dimensions: number;
  /** Hatchings written as areas with a pattern, and as single lines. */
  readonly hatchings: { readonly areas: number; readonly lines: number };
  /** Pictures on the sheet: this file format cannot hold them. */
  readonly picturesLeftOut: number;
  /** Fillings of views that are not in the file; their lines are complete. The one who saves the file says so. */
  readonly shadingLeftOut: number;
  /** Characters the file cannot say; a question mark stands for each. */
  readonly missingSigns: readonly string[];
}

/** notReady: the sheet is still being calculated; tooLarge and badGeometry as for a single view. */
export type SheetDxfResult = SheetDxf | { readonly ok: false; readonly reason: "notReady" | DxfProblem };

/** The widths a line may have in the file, in hundredths of a mm. */
const WEIGHTS = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
const weightOf = (width: number): number => WEIGHTS.reduce((best, w) => (Math.abs(w - width * 100) < Math.abs(best - width * 100) ? w : best));

/** What a layer gives its lines; a line that differs says so itself. */
const LAYER_WIDTH: Readonly<Record<SheetLayer, number>> = {
  VISIBLE: LINE_WIDTHS.edge, NARROW: LINE_WIDTHS.thin, HIDDEN: LINE_WIDTHS.thin, CENTER: LINE_WIDTHS.thin, HATCH: 0.18, DIMENSIONS: LINE_WIDTHS.thin, TEXT: LINE_WIDTHS.thin, FRAME: LINE_WIDTHS.frame,
};
const CONTINUOUS = "Continuous";
const MODEL = "*Model_Space";
const PAPER = "*Paper_Space";
const FONTS = [{ name: "Standard", file: "arial.ttf" }, { name: "BOLD", file: "arialbd.ttf" }] as const;

function layerOf(mark: SceneMark): SheetLayer {
  const { owner } = mark;
  if (owner.kind === "sheetSketch") return owner.dimension !== undefined ? "DIMENSIONS" : mark.kind === "stroke" && mark.width > LINE_WIDTHS.thin ? "VISIBLE" : "NARROW";
  if (owner.kind === "dimension" || owner.kind === "symbol" || owner.kind === "revisionMark") return "DIMENSIONS";
  if (owner.kind === "centre") return "CENTER";
  if (mark.kind === "text") return "TEXT";
  if (owner.kind === "frame" || owner.kind === "title" || owner.kind === "table") return "FRAME";
  if (owner.kind === "hatch") return "HATCH";
  if (mark.kind === "stroke") {
    if (owner.kind === "line") return mark.dash ? "HIDDEN" : mark.width > LINE_WIDTHS.thin ? "VISIBLE" : "NARROW";
    if (owner.kind === "cutLine" || (owner.kind === "view" && !owner.sign && mark.dash)) return "CENTER";
  }
  return "NARROW";
}

/** A table of names that are given out as they are needed, each with a handle. */
class Named<T> {
  readonly entries = new Map<string, { readonly name: string; readonly handle: string; readonly value: T }>();
  private readonly names = new Set<string>();
  private readonly file: FileState;

  constructor(file: FileState) {
    this.file = file;
  }

  take(key: string, wanted: string, value: T): string {
    const known = this.entries.get(key);
    if (known) return known.name;
    let name = wanted;
    for (let n = 2; this.names.has(name); n++) name = `${wanted}_${n}`;
    this.names.add(name);
    this.entries.set(key, { name, handle: newHandle(this.file), value });
    return name;
  }
}

/** "1-10" for a view drawn 1:10, in letters every program takes for a name. */
function scaleName(factor: number): string {
  const ratio = (n: number): string => String(Math.round(n * 1000) / 1000).replace(".", "_");
  return factor >= 1 ? `${ratio(factor)}-1` : `1-${ratio(1 / factor)}`;
}

/** Everything that is drawn, once into the sheet and once into the picture of each dimension. */
class Sheet {
  readonly file: FileState;
  readonly lineTypes: Named<readonly number[]>;
  readonly styles: Named<StyleValues>;
  readonly layerLines = new Map<SheetLayer, string>();
  readonly missing = new Set<string>();
  /** The blocks of the dimensions, with the handles their contents belong to. */
  readonly blocks: { readonly name: string; readonly record: string; readonly body: Groups }[] = [];
  /** The blocks of the tolerance frames, datum letters, surface signs and signs of a change, one for each. */
  readonly signs: { readonly name: string; readonly record: string; readonly body: Groups }[] = [];
  readonly hatchings = { areas: 0, lines: 0 };
  private readonly flip: (p: FlatPoint) => FlatPoint;
  private readonly turned: ReturnType<typeof paperView>;
  private readonly plain: boolean;

  constructor(file: FileState, height: number, plain: boolean) {
    this.file = file;
    this.plain = plain;
    this.lineTypes = new Named(file);
    this.styles = new Named(file);
    this.turned = paperView({ minU: 0, minV: 0, maxU: 0, maxV: 0 }, 0, height, 1);
    this.flip = (p) => this.turned.at(p.x, p.y);
  }

  /** The head every entity has. */
  private entity(to: Groups, owner: string, kind: string, layer: SheetLayer, classes: readonly string[], style: { readonly width?: number; readonly dash?: readonly number[] | undefined } = {}): void {
    to.object(kind, owner, ["AcDbEntity"]);
    to.put(8, layer);
    if (style.width !== undefined) {
      const type = style.dash?.length ? this.lineType(layer, style.dash) : CONTINUOUS;
      const usual = this.layerLines.get(layer) ?? this.layerLines.set(layer, type).get(layer);
      if (type !== usual) to.put(6, type);
      const weight = weightOf(style.width);
      if (weight !== weightOf(LAYER_WIDTH[layer])) to.put(370, weight);
    }
    for (const name of classes) to.put(100, name);
  }

  private lineType(layer: SheetLayer, dash: readonly number[]): string {
    if (!dash.every((d) => d >= 0) || !dash.some((d) => d > 0)) throw new DxfError("badGeometry");
    // Strokes and gaps by turns: an odd number of them runs through twice before it repeats.
    const whole = dash.length % 2 ? [...dash, ...dash] : dash;
    return this.lineTypes.take(whole.join(" "), layer === "HIDDEN" || layer === "CENTER" ? layer : "DASHED", whole);
  }

  curve(to: Groups, owner: string, layer: SheetLayer, curve: FlatCurve, style: Pick<SceneStroke, "width" | "dash">): void {
    if (curve.kind === "point") {
      this.entity(to, owner, "POINT", layer, ["AcDbPoint"], { width: style.width });
      to.point(10, this.flip(curve.at));
      return;
    }
    const turned = paperCurve(this.turned, curve);
    if (!turned) return;
    for (const shape of shapesOf(turned)) {
      if (shape.kind === "segment") {
        this.entity(to, owner, "LINE", layer, ["AcDbLine"], style);
        to.point(10, shape.a);
        to.point(11, shape.b);
      } else if (shape.kind === "conic" && shape.a === shape.b) {
        const whole = shape.sweep >= TURN;
        this.entity(to, owner, whole ? "CIRCLE" : "ARC", layer, ["AcDbCircle"], style);
        to.point(10, shape.center);
        to.number(40, shape.a);
        if (whole) continue;
        to.put(100, "AcDbArc");
        to.number(50, (shape.from * 180) / Math.PI, 9);
        to.number(51, (positive(shape.from + shape.sweep) * 180) / Math.PI, 9);
      } else if (this.plain) this.polyline(to, owner, layer, shape.kind === "conic" ? conicPoints(shape, FLATTEN_MM) : shape.points, style);
      else if (shape.kind === "conic") this.ellipse(to, owner, layer, shape, style);
      else if (turned.kind === "spline") this.spline(to, owner, layer, bezierPieces(turned), style);
    }
  }

  private polyline(to: Groups, owner: string, layer: SheetLayer, points: readonly FlatPoint[], style: Pick<SceneStroke, "width" | "dash">): void {
    this.entity(to, owner, "LWPOLYLINE", layer, ["AcDbPolyline"], style);
    to.put(90, points.length);
    // The pattern of a dashed line runs on through the corners.
    to.put(70, 128);
    for (const p of points) to.flat(10, p);
  }

  private ellipse(to: Groups, owner: string, layer: SheetLayer, c: Conic, style: Pick<SceneStroke, "width" | "dash">): void {
    // The file wants the long axis first; the other one lies a quarter turn further.
    const swap = c.b > c.a, [long, short] = swap ? [c.b, c.a] : [c.a, c.b];
    const axis = swap ? { x: -c.my * long, y: c.mx * long } : { x: c.mx * long, y: c.my * long };
    const from = positive(c.from - (swap ? Math.PI / 2 : 0));
    this.entity(to, owner, "ELLIPSE", layer, ["AcDbEllipse"], style);
    to.point(10, c.center);
    to.point(11, axis);
    to.point(210, { x: 0, y: 0 }, 1);
    to.number(40, Math.max(short / long, 1e-6), 9);
    to.number(41, c.sweep >= TURN ? 0 : from, 9);
    to.number(42, c.sweep >= TURN ? TURN : from + c.sweep, 9);
  }

  /** The exact curve as its Bezier pieces one behind the other, whatever knots it came with. */
  private spline(to: Groups, owner: string, layer: SheetLayer, pieces: readonly (readonly (readonly [number, number, number])[])[], style: Pick<SceneStroke, "width" | "dash">): void {
    const degree = pieces[0]!.length - 1;
    const poles = [pieces[0]![0]!, ...pieces.flatMap((p) => p.slice(1))];
    const weights = poles.map((p) => p[2] / poles[0]![2]);
    const rational = weights.some((w) => Math.abs(w - 1) > 1e-9);
    const knots = [0, ...pieces.flatMap((_, i) => Array<number>(degree).fill(i)), ...Array<number>(degree + 1).fill(pieces.length)];
    this.entity(to, owner, "SPLINE", layer, ["AcDbSpline"], style);
    to.point(210, { x: 0, y: 0 }, 1);
    to.put(70, 8 + (rational ? 4 : 0));
    to.put(71, degree);
    to.put(72, knots.length);
    to.put(73, poles.length);
    to.put(74, 0);
    for (const k of knots) to.number(40, k);
    if (rational) for (const w of weights) to.number(41, w, 12);
    for (const [x, y, w] of poles) to.point(10, { x: x / w, y: y / w });
  }

  private fill(to: Groups, owner: string, layer: SheetLayer, mark: SceneFill): void {
    const points = mark.points.map(this.flip);
    // Filled shapes of a sheet bulge everywhere: arrow heads and dots.
    for (let i = 2; i < points.length; i++) {
      this.entity(to, owner, "SOLID", layer, ["AcDbTrace"]);
      [points[0]!, points[i - 1]!, points[i]!, points[i]!].forEach((p, k) => to.point(10 + k, p));
    }
  }

  private text(to: Groups, owner: string, layer: SheetLayer, mark: SceneText): void {
    if (!(mark.height > 0)) throw new DxfError("badGeometry");
    if (!mark.text.trim()) return;
    const font = FONTS[mark.bold ? 1 : 0].name;
    const across = { start: 0, middle: 1, end: 2 }[mark.anchor];
    const at = this.flip(mark.at);
    const words = this.plain ? plainText(mark.text, this.missing) : "";
    // One that is too long for a single value can only be said in pieces, which a plain text has not.
    if (this.plain && words.length <= MOST_CHARS) {
      this.entity(to, owner, "TEXT", layer, ["AcDbText"]);
      to.point(10, at);
      to.number(40, mark.height);
      to.put(1, words);
      if (mark.upright) to.number(50, 90);
      to.put(7, font);
      if (across) {
        to.put(72, across);
        to.point(11, at);
      }
      to.put(100, "AcDbText");
      return;
    }
    this.entity(to, owner, "MTEXT", layer, ["AcDbMText"]);
    // Placed by the top of its capitals: programs agree on that, but not on how far below the letters the lower edge of such a text lies.
    to.point(10, mark.upright ? { x: at.x - mark.height, y: at.y } : { x: at.x, y: at.y + mark.height });
    to.number(40, mark.height);
    // No width: the text never breaks into a second line.
    to.number(41, 0);
    to.put(71, across + 1);
    to.put(72, 1);
    const chunks = richChunks(mark.text, this.missing);
    chunks.forEach((chunk, i) => to.put(i < chunks.length - 1 ? 3 : 1, chunk));
    to.put(7, font);
    // The direction it runs in: said as an angle, some programs take it for degrees and others for radians.
    if (mark.upright) to.point(11, { x: 0, y: 1 });
  }

  private area(to: Groups, owner: string, { rings, lines }: HatchArea): void {
    this.entity(to, owner, "HATCH", "HATCH", ["AcDbHatch"]);
    to.point(10, { x: 0, y: 0 });
    to.point(210, { x: 0, y: 0 }, 1);
    to.put(2, lines ? "_USER" : "SOLID");
    to.put(70, lines ? 0 : 1);
    to.put(71, 0);
    to.put(91, rings.length);
    rings.forEach((ring, i) => {
      // A closed line of straight pieces; the first one is an outer border.
      to.put(92, i === 0 ? 3 : 2);
      to.put(72, 0);
      to.put(73, 1);
      to.put(93, ring.length);
      for (const p of ring) to.flat(10, this.flip(p));
      to.put(97, 0);
    });
    // Inside is what an odd number of borders encloses.
    to.put(75, 0);
    to.put(76, lines ? 0 : 1);
    if (lines) {
      const turn = (lines.angle * Math.PI) / 180;
      to.number(52, lines.angle);
      to.number(41, lines.spacing);
      to.put(77, 0);
      to.put(78, 1);
      to.number(53, lines.angle);
      const base = this.flip(lines.base);
      to.number(43, base.x);
      to.number(44, base.y);
      to.number(45, -Math.sin(turn) * lines.spacing, 9);
      to.number(46, Math.cos(turn) * lines.spacing, 9);
      to.put(79, 0);
    }
    to.put(98, 1);
    to.flat(10, { x: 0, y: 0 });
  }

  /** `unused`: the cut faces no hatching has been found for yet. */
  private hatching(to: Groups, owner: string, mark: SceneStroke, unused: Set<SheetHatch>): boolean {
    if (this.plain || mark.owner.kind !== "hatch") return false;
    const { view, entry } = mark.owner;
    const lines = mark.curves.flatMap((c): Segment[] => (c.kind === "line" ? [[c.start, c.end]] : []));
    if (lines.length < mark.curves.length) return false;
    for (const hatch of unused) {
      const areas = hatch.view === view && hatch.entry === entry ? areasFor(hatch, lines) : null;
      if (!areas) continue;
      unused.delete(hatch);
      const written = areas.filter((a) => a.rings.length > 0);
      for (const area of written) this.area(to, owner, area);
      this.hatchings.areas += written.length;
      return true;
    }
    return false;
  }

  /** Pictures and the fillings of views are left out: the file holds lines, areas and texts. */
  mark(to: Groups, owner: string, mark: SceneMark, unused = new Set<SheetHatch>()): void {
    const layer = layerOf(mark);
    if (mark.kind === "fill") this.fill(to, owner, layer, mark);
    else if (mark.kind === "text") this.text(to, owner, layer, mark);
    else if (mark.kind === "stroke") {
      if (!(mark.width > 0)) throw new DxfError("badGeometry");
      if (this.hatching(to, owner, mark, unused)) return;
      if (layer === "HATCH") this.hatchings.lines++;
      for (const curve of mark.curves) this.curve(to, owner, layer, curve, mark);
    }
  }

  private turnedGeometry(g: MeasureGeometry): MeasureGeometry {
    const { flip } = this;
    if (g.kind === "linear") return { ...g, a: flip(g.a), b: flip(g.b), direction: { x: g.direction.x, y: -g.direction.y }, line: flip(g.line) };
    if (g.kind === "round") return { ...g, centre: flip(g.centre), touch: flip(g.touch) };
    return { ...g, apex: flip(g.apex), a: flip(g.a), b: flip(g.b), arc: flip(g.arc) };
  }

  /** A sign as a block of its own, placed where it stands: its marks have their places on the paper already. */
  sign(to: Groups, owner: string, marks: readonly SceneMark[]): void {
    const name = `SIGN_${this.signs.length + 1}`, record = newHandle(this.file), body = new Groups(this.file);
    this.signs.push({ name, record, body });
    for (const mark of marks) this.mark(body, record, mark);
    this.entity(to, owner, "INSERT", "DIMENSIONS", ["AcDbBlockReference"]);
    to.put(2, name);
    to.point(10, { x: 0, y: 0 });
  }

  /** A dimension with its picture; false when it has no points to measure between, and its marks are to be written as they are. */
  dimension(to: Groups, owner: string, measure: SceneMeasure, marks: readonly SceneMark[], numbers: Numbers): boolean {
    const data = dimensionData(measure, this.turnedGeometry(measure.geometry), numbers, this.missing);
    if (!data) return false;
    const name = `*D${this.blocks.length + 1}`, record = newHandle(this.file), body = new Groups(this.file);
    this.blocks.push({ name, record, body });
    for (const mark of marks) this.mark(body, record, mark);
    const { style, geometry: g } = data;
    this.entity(to, owner, "DIMENSION", "DIMENSIONS", ["AcDbDimension"]);
    to.put(2, name);
    to.point(10, defining(g));
    to.point(11, this.flip(measure.textAt));
    // 32: the block is this one's alone; 128: the text stands where it was put.
    to.put(70, { linear: 0, diameter: 3, radius: 4, angle: 5 }[g.kind === "round" ? g.of : g.kind] + 32 + 128);
    to.put(71, 5);
    // For programs that show this number as it is. An angle is in radians here.
    to.number(42, g.kind === "angle" ? (data.value * Math.PI) / 180 : data.value, 9);
    to.put(1, data.text);
    to.put(3, this.styles.take(JSON.stringify(style), `SHEET_${scaleName(measure.factor)}`, style));
    this.definition(to, data);
    return true;
  }

  private definition(to: Groups, { geometry: g }: DimensionData): void {
    if (g.kind === "linear") {
      to.put(100, "AcDbAlignedDimension");
      to.point(13, g.a);
      to.point(14, g.b);
      to.number(50, (positive(Math.atan2(g.direction.y, g.direction.x)) * 180) / Math.PI, 9);
      to.put(100, "AcDbRotatedDimension");
    } else if (g.kind === "round") {
      to.put(100, g.of === "diameter" ? "AcDbDiametricDimension" : "AcDbRadialDimension");
      to.point(15, onCircle(g, 1));
      to.number(40, 0);
    } else {
      to.put(100, "AcDb3PointAngularDimension");
      to.point(13, g.a);
      to.point(14, g.b);
      to.point(15, g.apex);
    }
  }
}

/** The point of the circle the line goes to, or the one across from it. */
function onCircle(g: Extract<MeasureGeometry, { kind: "round" }>, way: 1 | -1): FlatPoint {
  const dx = g.touch.x - g.centre.x, dy = g.touch.y - g.centre.y, length = Math.hypot(dx, dy);
  const [x, y] = length > 0 ? [dx / length, dy / length] : [1, 0];
  return { x: g.centre.x + way * x * g.radius, y: g.centre.y + way * y * g.radius };
}

/** Group 10 of a dimension: where the dimension line meets the second extension line, the far side of a diameter, the centre of a radius, a point of the arc. */
function defining(g: MeasureGeometry): FlatPoint {
  if (g.kind === "angle") return g.arc;
  if (g.kind === "round") return g.of === "diameter" ? onCircle(g, -1) : g.centre;
  const along = (g.b.x - g.line.x) * g.direction.x + (g.b.y - g.line.y) * g.direction.y;
  return { x: g.line.x + along * g.direction.x, y: g.line.y + along * g.direction.y };
}

function table(to: Groups, name: string, count: number, records: (owner: string) => void): void {
  to.put(0, "TABLE");
  to.put(2, name);
  const handle = newHandle(to.file);
  to.put(5, handle);
  to.put(330, "0");
  to.put(100, "AcDbSymbolTable");
  to.put(70, count);
  if (name === "DIMSTYLE") {
    to.put(100, "AcDbDimStyleTable");
    to.put(71, count);
  }
  records(handle);
  to.put(0, "ENDTAB");
}

function record(to: Groups, kind: string, owner: string, className: string, name: string, handle?: string): void {
  to.object(kind, owner, ["AcDbSymbolTableRecord", className], handle);
  to.put(2, name);
  to.put(70, 0);
}

function viewport(to: Groups, owner: string, width: number, height: number): void {
  record(to, "VPORT", owner, "AcDbViewportTableRecord", "*Active");
  to.flat(10, { x: 0, y: 0 });
  to.flat(11, { x: 1, y: 1 });
  to.flat(12, { x: width / 2, y: height / 2 });
  to.flat(13, { x: 0, y: 0 });
  to.flat(14, { x: 10, y: 10 });
  to.flat(15, { x: 10, y: 10 });
  to.point(16, { x: 0, y: 0 }, 1);
  to.point(17, { x: 0, y: 0 });
  // Shows the whole sheet with a little room around it.
  to.number(40, height * 1.1);
  to.number(41, Math.max(1, width / height));
  for (const [code, value] of [[42, 50], [43, 0], [44, 0], [50, 0], [51, 0]] as const) to.number(code, value);
  for (const [code, value] of [[71, 0], [72, 1000], [73, 1], [74, 3], [75, 0], [76, 0], [77, 0], [78, 0]] as const) to.put(code, value);
}

function lineTypeRecord(to: Groups, owner: string, name: string, dashes: readonly number[], handle?: string): void {
  record(to, "LTYPE", owner, "AcDbLinetypeTableRecord", name, handle);
  to.put(3, dashes.length ? dashes.join(" ") : "");
  to.put(72, 65);
  to.put(73, dashes.length);
  to.number(40, dashes.reduce((sum, d) => sum + d, 0));
  dashes.forEach((d, i) => {
    to.number(49, i % 2 ? -d : d);
    to.put(74, 0);
  });
}

/** The room between the number and the dimension line; below zero it also draws a frame around the number. */
const TEXT_GAP = 1;

function dimensionStyle(to: Groups, owner: string, name: string, style: StyleValues | undefined, font: string, handle?: string): void {
  record(to, "DIMSTYLE", owner, "AcDbDimStyleTableRecord", name, handle);
  const tolerance = style?.tolerance;
  const decimals = style?.decimals ?? 2;
  to.number(40, 1);
  to.number(41, ARROW_LENGTH);
  to.number(42, EXTENSION_GAP);
  to.number(43, 7);
  to.number(44, EXTENSION_OVER);
  if (tolerance) {
    to.number(47, tolerance.upper);
    // Counted downwards.
    to.number(48, -tolerance.lower);
  }
  to.number(140, TEXT_HEIGHT);
  to.number(144, style?.lengthFactor ?? 1, 9);
  to.number(146, 1);
  to.number(147, style?.framed ? -TEXT_GAP : TEXT_GAP);
  to.put(71, tolerance?.shown === "deviations" ? 1 : 0);
  to.put(72, tolerance?.shown === "limits" ? 1 : 0);
  // Numbers lie along the line, above it.
  to.put(73, 0);
  to.put(74, 0);
  to.put(77, 1);
  // All decimals are written, as many as the sheet shows.
  to.put(78, 0);
  to.put(79, 0);
  to.put(179, style?.angular ? decimals : 2);
  to.put(271, decimals);
  to.put(272, tolerance?.shown === "limits" ? decimals : (tolerance?.decimals ?? decimals));
  to.put(277, 2);
  to.put(278, style?.comma ? 44 : 46);
  to.put(340, font);
}

function tables(to: Groups, sheet: Sheet, scene: SheetScene, spaces: { readonly model: string; readonly paper: string }): void {
  const lineTypes = [...sheet.lineTypes.entries.values()], styles = [...sheet.styles.entries.values()];
  const fonts = FONTS.map((f) => ({ ...f, handle: newHandle(to.file) }));
  to.put(0, "SECTION");
  to.put(2, "TABLES");
  table(to, "VPORT", 1, (owner) => viewport(to, owner, scene.width, scene.height));
  table(to, "LTYPE", 3 + lineTypes.length, (owner) => {
    for (const name of ["ByBlock", "ByLayer", CONTINUOUS]) lineTypeRecord(to, owner, name, []);
    for (const t of lineTypes) lineTypeRecord(to, owner, t.name, t.value, t.handle);
  });
  table(to, "LAYER", 1 + SHEET_LAYERS.length, (owner) => {
    for (const name of ["0", ...SHEET_LAYERS]) {
      record(to, "LAYER", owner, "AcDbLayerTableRecord", name);
      // Black on white paper, white on a dark screen.
      to.put(62, 7);
      to.put(6, sheet.layerLines.get(name as SheetLayer) ?? CONTINUOUS);
      to.put(370, name === "0" ? -3 : weightOf(LAYER_WIDTH[name as SheetLayer]));
    }
  });
  table(to, "STYLE", fonts.length, (owner) => {
    for (const font of fonts) {
      record(to, "STYLE", owner, "AcDbTextStyleTableRecord", font.name, font.handle);
      to.number(40, 0);
      to.number(41, 1);
      to.number(50, 0);
      to.put(71, 0);
      to.number(42, TEXT_HEIGHT);
      to.put(3, font.file);
      to.put(4, "");
    }
  });
  table(to, "VIEW", 0, () => {});
  table(to, "UCS", 0, () => {});
  table(to, "APPID", 1, (owner) => record(to, "APPID", owner, "AcDbRegAppTableRecord", "ACAD"));
  table(to, "DIMSTYLE", 1 + styles.length, (owner) => {
    dimensionStyle(to, owner, "Standard", undefined, fonts[0]!.handle);
    for (const s of styles) dimensionStyle(to, owner, s.name, s.value, fonts[0]!.handle, s.handle);
  });
  table(to, "BLOCK_RECORD", 2 + sheet.blocks.length + sheet.signs.length, (owner) => {
    for (const { name, record: handle } of [{ name: MODEL, record: spaces.model }, { name: PAPER, record: spaces.paper }, ...sheet.blocks, ...sheet.signs]) {
      to.object("BLOCK_RECORD", owner, ["AcDbSymbolTableRecord", "AcDbBlockTableRecord"], handle);
      to.put(2, name);
      to.put(340, "0");
    }
  });
  to.put(0, "ENDSEC");
}

/** The beginning of a block or its end; what belongs to the paper space says so. */
function blockEdge(to: Groups, kind: "BLOCK" | "ENDBLK", owner: string, paper: boolean): void {
  to.object(kind, owner, ["AcDbEntity"]);
  if (paper) to.put(67, 1);
  to.put(8, "0");
  to.put(100, kind === "BLOCK" ? "AcDbBlockBegin" : "AcDbBlockEnd");
}

function blockBegin(to: Groups, name: string, owner: string): void {
  blockEdge(to, "BLOCK", owner, name === PAPER);
  to.put(2, name);
  // 1: made by a program for one dimension, without a name of its own.
  to.put(70, name.startsWith("*D") ? 1 : 0);
  to.point(10, { x: 0, y: 0 });
  to.put(3, name);
  to.put(1, "");
}

/** The sheet as a file. Marks that are only for the screen are not in it. The caller asks first where the sheet has warnings, as for the PDF. */
export function writeSheetDxf(scene: SheetScene, options: SheetDxfOptions = {}): SheetDxfResult {
  if (scene.pending) return { ok: false, reason: "notReady" };
  const { format } = options;
  const numbers: Numbers = { unitMm: format ? lengthUnitInfo(lengthUnitOf(format.settings)).mmPerUnit : 1, comma: format?.decimalComma === true };
  const file: FileState = { handle: 1, bytesLeft: EXPORT_FORMATS.dxf.maxBytes };
  try {
    if (!(scene.width > 0 && scene.height > 0)) throw new DxfError("badGeometry");
    const sheet = new Sheet(file, scene.height, options.plain === true);
    const spaces = { model: newHandle(file), paper: newHandle(file) };
    const marks = scene.marks.filter((m) => !m.screenOnly);
    const unused = new Set(options.hatches);
    const measures = new Map(options.plain ? [] : scene.measures?.map((m) => [m.dimension, m]));
    const own = new Map<string, SceneMark[]>();
    for (const mark of marks) if (mark.owner.kind === "dimension") (own.get(mark.owner.id) ?? own.set(mark.owner.id, []).get(mark.owner.id)!).push(mark);
    const written = new Set<string>();
    const signs = new Map<string, SceneMark[]>();
    for (const mark of marks) if (mark.owner.kind === "symbol" || mark.owner.kind === "revisionMark") (signs.get(mark.owner.id) ?? signs.set(mark.owner.id, []).get(mark.owner.id)!).push(mark);

    const entities = new Groups(file);
    for (const mark of marks) {
      if (mark.owner.kind === "dimension") {
        const { id } = mark.owner, measure = measures.get(id);
        if (written.has(id)) continue;
        if (measure && sheet.dimension(entities, spaces.model, measure, own.get(id)!, numbers)) {
          written.add(id);
          continue;
        }
        measures.delete(id);
      }
      if (mark.owner.kind === "symbol" || mark.owner.kind === "revisionMark") {
        const { id } = mark.owner;
        if (!written.has(id)) sheet.sign(entities, spaces.model, signs.get(id)!);
        written.add(id);
        continue;
      }
      sheet.mark(entities, spaces.model, mark, unused);
    }

    const blocks = new Groups(file);
    const parts = [blocks];
    for (const [name, handle] of [[MODEL, spaces.model], [PAPER, spaces.paper]] as const) {
      blockBegin(blocks, name, handle);
      blockEdge(blocks, "ENDBLK", handle, name === PAPER);
    }
    for (const { name, record: handle, body } of [...sheet.blocks, ...sheet.signs]) {
      const begin = new Groups(file), end = new Groups(file);
      blockBegin(begin, name, handle);
      blockEdge(end, "ENDBLK", handle, false);
      parts.push(begin, body, end);
    }

    const before = new Groups(file);
    tables(before, sheet, scene, spaces);
    const objects = new Groups(file);
    objects.put(0, "SECTION");
    objects.put(2, "OBJECTS");
    const root = newHandle(file), groups = newHandle(file);
    objects.object("DICTIONARY", "0", ["AcDbDictionary"], root);
    objects.put(281, 1);
    objects.put(3, "ACAD_GROUP");
    objects.put(350, groups);
    objects.object("DICTIONARY", root, ["AcDbDictionary"], groups);
    objects.put(281, 1);
    objects.put(0, "ENDSEC");
    objects.put(0, "EOF");

    const header = new Groups(file);
    header.put(0, "SECTION");
    header.put(2, "HEADER");
    const variable = (name: string, write: () => void): void => {
      header.put(9, name);
      write();
    };
    variable("$ACADVER", () => header.put(1, "AC1015"));
    variable("$DWGCODEPAGE", () => header.put(3, "ANSI_1252"));
    variable("$INSBASE", () => header.point(10, { x: 0, y: 0 }));
    variable("$EXTMIN", () => header.point(10, { x: 0, y: 0 }));
    variable("$EXTMAX", () => header.point(10, { x: scene.width, y: scene.height }));
    variable("$LIMMIN", () => header.flat(10, { x: 0, y: 0 }));
    variable("$LIMMAX", () => header.flat(10, { x: scene.width, y: scene.height }));
    variable("$LTSCALE", () => header.number(40, 1));
    variable("$MEASUREMENT", () => header.put(70, 1));
    // Millimetres.
    variable("$INSUNITS", () => header.put(70, 4));
    // The first handle that is still free.
    variable("$HANDSEED", () => header.put(5, newHandle(file)));
    header.put(0, "ENDSEC");
    header.put(0, "SECTION");
    header.put(2, "CLASSES");
    header.put(0, "ENDSEC");

    const section = (name: string, content: string): string => `0\r\nSECTION\r\n2\r\n${name}\r\n${content}0\r\nENDSEC\r\n`;
    const text = [header.text(), before.text(), section("BLOCKS", parts.map((p) => p.text()).join("")), section("ENTITIES", entities.text()), objects.text()].join("");
    return {
      ok: true,
      bytes: new TextEncoder().encode(text),
      dimensions: sheet.blocks.length,
      hatchings: sheet.hatchings,
      picturesLeftOut: marks.filter((m) => m.kind === "image").length,
      shadingLeftOut: marks.filter((m) => m.kind === "raster").length,
      missingSigns: [...sheet.missing],
    };
  } catch (error) {
    if (error instanceof DxfError) return { ok: false, reason: error.problem };
    throw error;
  }
}
