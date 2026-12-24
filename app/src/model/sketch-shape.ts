// What a sketch shape is: a module in sketch-shapes/ that says which points, curves and constraints one drawn shape
// (a line, a rectangle, a circle ...) puts into the sketch. The editor owns everything around it: it opens a draft, lets the
// shape fill it, records the one step and solves and commits the result (sketch-editor.ts). A new shape is a new file in
// sketch-shapes/ that default-exports a ShapeModule; it is found by the registry (sketch-shape-registry.ts) and needs no change
// anywhere else except what is new in the document itself (the step kind).
//
// The shape's input is typed by its id: a module adds its entry to ShapeInputs from its own file,
//
//   declare module "../sketch-shape.ts" {
//     interface ShapeInputs { arc: ArcInput }
//   }
//
// so editor.addShape("arc", input) is checked against it and no shared list has to be edited.
import type { ObjectOf, ObjectParam, ParseEnv, Shape } from "../commands/params.ts";
import type { ConstraintKind, DimensionKind, GeometricConstraint, IdKind, Quantity, Scalar, SketchData, SketchPattern, SketchPoint, SketchSpline, SketchStep, SketchText, Vec2 } from "../document/types.ts";
import type { PointInput } from "./editors.ts";
import type { Normalizer } from "./sketch-normalize.ts";
import type { RemovalHooks } from "./sketch-removal.ts";

/**
 * The refusals the interface words itself in the user's language (sketch.reject.invalidCode.<code>, de/sketch/invalid.ts and en/sketch/invalid.ts),
 * each with the names of the numbers its text carries ({name} in the text; whole numbers only: a length would need the document unit and the
 * decimal separator of the language, so the sentences of lengths name no number). The sentence says what is wrong with what the user did and what to do;
 * what the user was making (a line, an ellipse, a mirror) is the title of the dialog, so the sentences do not repeat it. A refusal without a
 * code shows the editor's English message: only a command or a script can run into one (the checks of units, signs and ids, which the tools
 * and fields of the interface settle before they ask), and tests/unit/model/invalid-codes.test.ts keeps that list.
 */
export const INVALID_CODES = {
  // Points and places
  pointsSame: [],
  onCentre: [],
  pointExists: [],
  // Dimensions and the editor
  dimensionParallel: [],
  dimensionNoDirection: [],
  circlesCross: [],
  angleRange: [],
  dimensionNotPositive: [],
  projectedArc: [],
  noSuchDimension: [],
  sketchGone: [],
  editorFinished: [],
  dragRunning: [],
  dragProjected: [],
  dragOver: [],
  // Lines, rectangles, circles, arcs, slots
  centerlineNotLine: [],
  rectangleFlat: [],
  rectangleNoWidth: [],
  circleCollinear: [],
  noTangentCircle: [],
  noTangentCircleRadius: [],
  arcRadiiDiffer: [],
  arcTangentStart: [],
  slotTooWide: [],
  slotCapsDiffer: [],
  polygonSides: ["min", "max", "got"],
  // Ellipses, conics, splines, text
  ellipseMajorOnCentre: [],
  ellipseMinorSmall: [],
  ellipseRadiiEqual: [],
  ellipseMinorLarger: [],
  conicCollinear: [],
  conicFullness: [],
  splineFewFit: ["min", "got"],
  splineFewControl: ["min", "got"],
  splineNoFit: [],
  splineFewClosed: ["min", "got"],
  // Closing or opening a spline that was not made by the spline tools (a piece that was cut, an offset or a projected curve): it would change its shape.
  splineCloseShape: [],
  textOutline: [],
  // Mirror and patterns
  copyNothing: [],
  copyTwice: [],
  mirrorLineZero: [],
  mirrorLineSource: [],
  mirrorNothing: [],
  mirrorText: [],
  mirrorPatternCopy: [],
  patternPatternCopy: [],
  patternTooFew: [],
  patternTooMany: ["max", "got"],
  patternValues: ["places", "perPlace", "max"],
  patternNoRoom: ["max"],
  patternAngleRange: [],
  patternCentreSource: [],
  // Changing what is there (model/sketch-modify.ts; the tools throw them). {name} is the name the user sees of a dimension (d3).
  modifyPatternCopy: [],
  modifyProjected: [],
  modifyText: [],
  modifyFormulaInUse: ["name"],
  trimNoCut: [],
  extendNoHit: [],
  filletTangent: [],
  filletTooLarge: [],
  chamferNotLines: [],
  blendNoEnds: [],
  offsetTooLarge: [],
  // limit: the largest distance the curve allows on that side, in mm (a number; the interface writes it in the document unit, see refusalText).
  offsetTooLargeMax: ["limit"],
  offsetApproxFailed: [],
  scaleFormula: ["name"],
  moveBound: ["name"],
  // The solver left the selection somewhere else than the motion put it, and no constraint or dimension of the sketch can be named as the reason.
  moveNoArrival: [],
  // A copy that is not shifted or turned would lie on its source.
  copyNoMove: [],
  // The engine would list more places where curves cut each other than it allows. found: how many it counted when it stopped (at least), allowed: the limit.
  curveCutsLimit: ["found", "allowed"],
  // The engine could not work out where the curves cut each other (a problem of the sketch or a limit other than the places), the details are in the English message.
  curveOpsFailed: [],
  conicRhoFormula: [],
  breakNoCut: [],
  cornerNoCorner: [],
  chamferNoFit: [],
  breakGap: [],
  blendSameCurve: [],
  // Constraints that join several elements (model/constraint-check.ts; only a command or a script can ask for what these refuse, the tools of the
  // interface do not let the user pick it and say the same sentence as their hint)
  curvatureNoJoint: [],
  curvatureNoEnds: [],
  curvatureTwoLines: [],
  curvatureLineCurved: [],
  curvatureSelf: [],
  polygonChain: [],
  polygonCircle: [],
  // Projections (model/sketch-projections.ts): a body made at or after the sketch, a pick that brings nothing new, an element
  // that came from no projection (the face's own edges) to unlink or to remove, a rational spline that has no own form.
  projectLate: [],
  projectMesh: [],
  projectNothing: [],
  unlinkNotLinked: [],
  removeNotProjected: [],
  unlinkRational: [],
  copyRational: [],
} as const satisfies Record<string, readonly string[]>;

export type InvalidCode = keyof typeof INVALID_CODES;

/** The numbers a refusal's text carries, by the names its code lists. */
export type InvalidParams<C extends InvalidCode = InvalidCode> = { readonly [K in (typeof INVALID_CODES)[C][number]]: string | number };

/** What follows the English message: nothing, or the code and (for a code that lists names) its numbers. */
type InvalidArgs = { [C in InvalidCode]: (typeof INVALID_CODES)[C] extends readonly [] ? [code: C] : [code: C, params: InvalidParams<C>] }[InvalidCode];

/**
 * An edit the user cannot make (bad value, unknown element): the editor answers it as an "invalid" outcome with this message. The message is
 * English (commands and logs read it); a refusal that has a code is shown in the user's language instead, with the numbers of params in it.
 */
export class Invalid extends Error {
  readonly code: InvalidCode | undefined;
  readonly params: Readonly<Record<string, string | number>> | undefined;
  /** Element ids a refusal is about (moveBound: what holds the selection). Not part of the text; the interface names them like the sketch does. */
  ids: readonly string[] | undefined;
  constructor(message: string, ...rest: InvalidArgs | []) {
    super(message);
    this.code = rest[0];
    this.params = (rest as unknown[])[1] as Readonly<Record<string, string | number>> | undefined;
  }
}

/** The part of an "invalid" outcome a refusal's code and numbers make (nothing for a refusal without a code). */
export function invalidParts(e: Invalid): { code?: InvalidCode; params?: Readonly<Record<string, string | number>>; ids?: readonly string[] } {
  return e.code === undefined ? {} : { code: e.code, ...(e.params ? { params: e.params } : {}), ...(e.ids ? { ids: e.ids } : {}) };
}

/** How far a number is put away from the geometry it measures when the editor places a dimension itself. */
export const LABEL_OFFSET_MM = 6;

/** The input of every shape, keyed by shape id. Empty here; each module under sketch-shapes/ adds its own entry. */
export interface ShapeInputs {}

export type ShapeId = keyof ShapeInputs;

/**
 * The part of the editor's draft a shape may use. Every id it hands out is recorded as a member of the shape's step; points and
 * curves are added through these calls or pushed to `sketch` directly (the draft is a copy; nothing reaches the document before the
 * editor has solved it).
 */
export interface ShapeDraft {
  readonly sketch: SketchData;
  /**
   * A new element id of the kind (point "p", line "l", circle "c", arc "r", ellipse "e", elliptical arc "u", spline "n", conic "o", text "t", pattern "m",
   * constraint "k", dimension "d").
   */
  id(kind: IdKind): string;
  /** A new point at the coordinates. */
  newPoint(x: number, y: number): string;
  /** The point an input stands for: an existing one, a new free one, or a new one tied to the origin, a face corner or a curve. */
  point(input: PointInput): string;
  position(id: string): SketchPoint;
  /** A line between two points; role "centerline" makes it a centre line (always a construction line, drawn dash-dot). */
  line(p1: string, p2: string, opts?: ShapeCurveOptions & { role?: "centerline" }): string;
  /** A full circle around a point; radius in mm. */
  circle(center: string, radius: number, opts?: ShapeCurveOptions): string;
  /** An arc from start to end, counter-clockwise around center; its radius is |start - center| and is not stored. */
  arc(center: string, start: string, end: string, opts?: ShapeCurveOptions): string;
  /** An ellipse from its centre and the ends of its major and minor axes (minorEnd a quarter turn counter-clockwise from majorEnd). */
  ellipse(center: string, majorEnd: string, minorEnd: string, opts?: ShapeCurveOptions): string;
  /**
   * A piece of an ellipse, counter-clockwise from start to end: the ellipse as `ellipse` takes it plus two points of the sketch on it. All five
   * points differ (start and end alike would be the whole ellipse). Trimming and breaking an ellipse make it.
   */
  ellipseArc(center: string, majorEnd: string, minorEnd: string, start: string, end: string, opts?: ShapeCurveOptions): string;
  /** A B-spline; the fields are the protocol's (SketchSpline) without id and construction. An empty fit list is not written. */
  spline(spec: Omit<SketchSpline, "id" | "construction">, opts?: ShapeCurveOptions): string;
  /** A conic from start to end with the apex between and the fullness rho (a fixed value, never an unknown). */
  conic(start: string, apex: string, end: string, rho: Scalar, opts?: ShapeCurveOptions): string;
  /** A line of text with its fixed outlines; anchor and direction are points of the sketch. */
  text(spec: Omit<SketchText, "id" | "construction">, opts?: ShapeCurveOptions): string;
  /** A rectangular or circular pattern; the copies it names are ordinary elements the shape has made itself. */
  pattern(spec: Omit<SketchPattern, "id">): string;
  /** A constraint without a value; one to three references (three for the symmetric kind), a polygon its circle and its sides (up to 100 lines). */
  constraint(kind: ConstraintKind, refs: string[], extra?: Pick<GeometricConstraint, "sidesExpression">): string;
  /** label: the absolute point the number is to sit at; the document stores it relative to the measured geometry. */
  dimension(kind: DimensionKind, refs: string[], value: Quantity, label: Vec2): string;
}

/** What every curve a shape makes can be told besides its points. */
export interface ShapeCurveOptions {
  /** A construction curve belongs to no profile. */
  construction?: boolean;
}

/**
 * How a shape is offered as a command (the generic command sketch.<shape id>.add, defined once for every shape that has this; the shape
 * adds no command file). Made with defineShapeCommand so the parameters and what is built from them stay typed together.
 */
export interface ShapeCommand<K extends ShapeId = ShapeId> {
  /** The parameters of the command (the checks and the description of the command list come from them). */
  readonly params: ObjectParam<Shape>;
  /**
   * The input of the shape from the checked parameters. env reads values with units and formulas (resolveQuantity of commands/params.ts);
   * a value that cannot be read answers with failParams like every other command.
   */
  input(params: Record<string, unknown>, env: ParseEnv): ShapeInputs[K];
}

/** Makes the command description of a shape: the parameters and the function that turns them into the shape's input. */
export function defineShapeCommand<K extends ShapeId, S extends Shape>(def: { params: ObjectParam<S>; input(params: ObjectOf<S>, env: ParseEnv): ShapeInputs[K] }): ShapeCommand<K> {
  return def;
}

export interface ShapeModule<K extends ShapeId = ShapeId> {
  readonly id: K;
  /** The kind of the one sketch step the editor records for the shape (also what names the shape: "Rectangle 2"). */
  readonly step: SketchStep["kind"];
  /** Fills the draft. Throws Invalid when the input cannot make this shape. */
  build(draft: ShapeDraft, input: ShapeInputs[K]): void;
  /** Offers the shape as the command sketch.<id>.add. Absent: no generic command (the line, rectangle and circle have commands of their own). */
  readonly command?: ShapeCommand<K>;
  /** What deleting an element of a kind does when the kind is not left to the default rules (model/sketch-removal.ts). One module per kind. */
  readonly removal?: RemovalHooks;
  /** Rules that bring a sketch with this shape in its normal form after every change (model/sketch-normalize.ts). Ids are unique. */
  readonly normalize?: Normalizer | readonly Normalizer[];
}
