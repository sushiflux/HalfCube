// The lines of a view as the engine answers them (drawing.views, drawing.section): numbers in a payload, read here into curves. Everything is checked while it is read, so
// whatever uses the curves can rely on finite numbers and on lists that belong together. Pure functions.
import type { BufferRef, DrawingArea, DrawingBox, DrawingDoubt, DrawingLeftOut, DrawingSectionResult, DrawingViewsResult, DrawingViewResult } from "../engine/generated/protocol.ts";

/** A point of a flat picture. In a view: x to the right, y up, in mm of the model. On a sheet: x to the right, y down, in mm of paper. */
export interface FlatPoint {
  readonly x: number;
  readonly y: number;
}

export interface SplineCurve {
  readonly kind: "spline";
  readonly degree: number;
  readonly periodic: boolean;
  readonly poles: readonly FlatPoint[];
  /** One per pole; all 1 when it is not rational. */
  readonly weights: readonly number[];
  /** The distinct knots, rising, and how often each counts. */
  readonly knots: readonly number[];
  readonly multiplicities: readonly number[];
}

/**
 * An exact curve in a flat picture. Arcs run from start to end counter-clockwise for the eye, unless `clockwise` says otherwise (the SVG sweep flag 1). Putting a view
 * on the sheet turns the y coordinate over but not the picture, so an arc of a view gets no flag there. `major` is the direction of the long axis with the length 1.
 */
export type FlatCurve =
  | { readonly kind: "point"; readonly at: FlatPoint }
  | { readonly kind: "line"; readonly start: FlatPoint; readonly end: FlatPoint }
  | { readonly kind: "circle"; readonly center: FlatPoint; readonly radius: number }
  | { readonly kind: "arc"; readonly center: FlatPoint; readonly radius: number; readonly start: FlatPoint; readonly end: FlatPoint; readonly clockwise?: true }
  | { readonly kind: "ellipse"; readonly center: FlatPoint; readonly major: FlatPoint; readonly longRadius: number; readonly shortRadius: number }
  | { readonly kind: "ellipseArc"; readonly center: FlatPoint; readonly major: FlatPoint; readonly longRadius: number; readonly shortRadius: number; readonly start: FlatPoint; readonly end: FlatPoint; readonly clockwise?: true }
  | SplineCurve;

/** A curve with every point put through `at`; `direction` does the same to the axis of an ellipse where `at` does more than to move. */
export function placeCurve(curve: FlatCurve, at: (p: FlatPoint) => FlatPoint, direction: (d: FlatPoint) => FlatPoint = (d) => d): FlatCurve {
  switch (curve.kind) {
    case "point":
      return { ...curve, at: at(curve.at) };
    case "line":
      return { ...curve, start: at(curve.start), end: at(curve.end) };
    case "circle":
      return { ...curve, center: at(curve.center) };
    case "arc":
      return { ...curve, center: at(curve.center), start: at(curve.start), end: at(curve.end) };
    case "ellipse":
      return { ...curve, center: at(curve.center), major: direction(curve.major) };
    case "ellipseArc":
      return { ...curve, center: at(curve.center), major: direction(curve.major), start: at(curve.start), end: at(curve.end) };
    case "spline":
      return { ...curve, poles: curve.poles.map(at) };
  }
}

/** sharp: an edge; smooth: an edge where two faces run into each other without a corner; outline: of a curved face; cut: where a section cuts a face; break: where a face breaks off at the edge of a broken-out place. */
export type LineClass = "sharp" | "smooth" | "outline" | "cut" | "break";

export interface ViewLine {
  readonly curve: FlatCurve;
  readonly class: LineClass;
  readonly visible: boolean;
  /** The body, by its place in the list of the request. */
  readonly entry: number;
  /** The persistent name of the edge, of the face for an outline, a cut and a break. */
  readonly name: string;
}

export interface ViewLines {
  /** Only "exact" may be handed on without a word (DrawingViewResult.trust). */
  readonly trust: DrawingViewResult["trust"];
  readonly doubts: readonly DrawingDoubt[];
  readonly leftOut: readonly DrawingLeftOut[];
  readonly box: DrawingBox | undefined;
  readonly lines: readonly ViewLine[];
}

/** A flat area of a section: the curves around it, in no order. What lies inside is told by the even-odd rule. */
export interface FlatArea {
  /** The body, by its place in the list of the request. */
  readonly entry: number;
  readonly border: readonly FlatCurve[];
}

export interface SectionLines extends ViewLines {
  /** The cut faces, to be hatched. */
  readonly areas: readonly FlatArea[];
  /** What bodies that were left whole hide of them. */
  readonly covers: readonly FlatArea[];
}

/** The cut faces of a section, or of a view with broken-out places; undefined for any other. */
export const cutFacesOf = (lines: ViewLines | SectionLines | undefined): readonly FlatArea[] | undefined => (lines && "areas" in lines ? lines.areas : undefined);

/** Lines the engine gave for some of the bodies of a sheet, with the bodies by their places in the list of the sheet: `among[i]` is the place of the i-th asked one. */
export function linesAmong<L extends ViewLines | SectionLines>(lines: L, among: readonly number[] | undefined): L {
  if (!among) return lines;
  const place = <T extends { readonly entry: number }>(x: T): T => ({ ...x, entry: among[x.entry]! });
  return {
    ...lines,
    doubts: lines.doubts.map((d) => ({ ...d, entries: d.entries.map((e) => among[e]!) })),
    leftOut: lines.leftOut.map(place),
    lines: lines.lines.map(place),
    ...("areas" in lines ? { areas: lines.areas.map(place), covers: lines.covers.map(place) } : {}),
  };
}

const KINDS = ["point", "line", "circle", "arc", "ellipse", "ellipseArc", "spline"] as const;
const CLASSES: readonly LineClass[] = ["sharp", "smooth", "outline", "cut", "break"];
/** Numbers per curve in the table, and per kind of curve in the list of coordinates (a spline has its own count). */
const TABLE_WIDTH = 7;
const LENGTHS = { point: 2, line: 4, circle: 3, arc: 7, ellipse: 6, ellipseArc: 10 } as const;

const broken = (what: string): Error => new Error(`The lines of a drawing: ${what}.`);

function curveOf(kind: (typeof KINDS)[number], n: Float64Array): FlatCurve {
  const p = (i: number): FlatPoint => ({ x: n[i]!, y: n[i + 1]! });
  if (kind !== "spline" && n.length !== LENGTHS[kind]) throw broken(`a ${kind} has ${n.length} numbers`);
  switch (kind) {
    case "point":
      return { kind, at: p(0) };
    case "line":
      return { kind, start: p(0), end: p(2) };
    case "circle":
      return { kind, center: p(0), radius: n[2]! };
    case "arc":
      return { kind, center: p(0), radius: n[2]!, start: p(3), end: p(5) };
    case "ellipse":
      return { kind, center: p(0), major: p(2), longRadius: n[4]!, shortRadius: n[5]! };
    case "ellipseArc":
      return { kind, center: p(0), major: p(2), longRadius: n[4]!, shortRadius: n[5]!, start: p(6), end: p(8) };
    case "spline": {
      const [degree = 0, periodic = 0, poles = 0, knots = 0] = n;
      if (![degree, poles, knots].every((x) => Number.isInteger(x) && x >= 1) || knots < 2 || n.length !== 4 + 3 * poles + 2 * knots) throw broken("the numbers of a spline do not belong together");
      const from = 4 + 2 * poles;
      return {
        kind,
        degree,
        periodic: periodic === 1,
        poles: Array.from({ length: poles }, (_, i) => p(4 + 2 * i)),
        weights: [...n.subarray(from, from + poles)],
        knots: [...n.subarray(from + poles, from + poles + knots)],
        multiplicities: [...n.subarray(from + poles + knots)],
      };
    }
  }
}

function numbersIn(ref: BufferRef, payload: ArrayBuffer | null, width: number): ArrayBuffer {
  if (ref.byteLength % width !== 0) throw broken("the table does not have the length the answer says");
  if (ref.byteLength === 0) return new ArrayBuffer(0);
  if (!payload || ref.offset < 0 || ref.byteLength < 0 || ref.offset + ref.byteLength > payload.byteLength) throw broken("the lines are not in the answer");
  // A copy: the buffer of the whole answer is let go of.
  return payload.slice(ref.offset, ref.offset + ref.byteLength);
}

function coordinates(ref: BufferRef, payload: ArrayBuffer | null): Float64Array {
  const numbers = new Float64Array(numbersIn(ref, payload, 8));
  if (!numbers.every(Number.isFinite)) throw broken("a coordinate is no number");
  return numbers;
}

function linesOf(ref: BufferRef, payload: ArrayBuffer | null, names: readonly string[], numbers: Float64Array): ViewLine[] {
  const table = new Uint32Array(numbersIn(ref, payload, TABLE_WIDTH * 4));
  return Array.from({ length: table.length / TABLE_WIDTH }, (_, i): ViewLine => {
    const [kind, lineClass, visible, entry, name, from, count] = table.subarray(i * TABLE_WIDTH, (i + 1) * TABLE_WIDTH) as unknown as [number, number, number, number, number, number, number];
    const text = names[name];
    if (KINDS[kind] === undefined || CLASSES[lineClass] === undefined || text === undefined || from + count > numbers.length) throw broken(`the curve ${i} is not described as it has to be`);
    return { curve: curveOf(KINDS[kind], numbers.subarray(from, from + count)), class: CLASSES[lineClass], visible: visible === 1, entry, name: text };
  });
}

function viewOf(view: DrawingViewResult, names: readonly string[], payload: ArrayBuffer | null, numbers: Float64Array): ViewLines {
  if (view.table.byteLength !== view.count * TABLE_WIDTH * 4) throw broken("the table does not have the length the answer says");
  return { trust: view.trust, doubts: view.doubts, leftOut: view.leftOut, box: view.box, lines: linesOf(view.table, payload, names, numbers) };
}

/** Reads the views of an answer. Throws when the payload does not hold what the message says. */
export const readViews = (message: Pick<DrawingViewsResult, "names" | "views">, payload: ArrayBuffer | null): ViewLines[] =>
  message.views.map((view) => viewOf(view, message.names, payload, coordinates(view.numbers, payload)));

/** Reads a section, like readViews. */
export function readSection(message: Pick<DrawingSectionResult, "names" | "view" | "borders" | "areas" | "covers">, payload: ArrayBuffer | null): SectionLines {
  const numbers = coordinates(message.view.numbers, payload);
  const borders = linesOf(message.borders, payload, message.names, numbers);
  const areaOf = (area: DrawingArea): FlatArea => {
    if (area.from + area.count > borders.length) throw broken("a border is not in the answer");
    return { entry: area.entry, border: borders.slice(area.from, area.from + area.count).map((line) => line.curve) };
  };
  return { ...viewOf(message.view, message.names, payload, numbers), areas: message.areas.map(areaOf), covers: message.covers.map(areaOf) };
}
