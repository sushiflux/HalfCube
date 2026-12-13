// Public types of the sketch rendering layer (step U2a). The tools and overlays of the main window import only this file.
// Members may be added; existing ones are never renamed or removed.
import type { DimensionKind } from "../../document/types.ts";
import type { SketchView } from "../../model/editors.ts";
import type { SketchFullColour } from "../../theme/sketch-colour-default.ts";
import type { CornerSnap } from "./corners.ts";

export type { CornerSnap };

/** How determined regions are highlighted: a narrow band on the inner side of the contour, or a 25 % fill. */
export type SketchHighlight = "band" | "fill";
/** The colour of fully constrained geometry: token sketchFull (green) or sketchFullBlue. Defined next to the theme-dependent start colour. */
export type { SketchFullColour };
export interface SketchLayerOptions {
  highlight: SketchHighlight;
  colour: SketchFullColour;
  showConstraints: boolean;
  showDimensions: boolean;
  /**
   * The other display checkboxes of the palette (display.ts says what each leaves out; hidden geometry is neither drawn, hovered, picked nor
   * snapped to). A missing member means shown.
   */
  showProfile?: boolean;
  showPoints?: boolean;
  showHelpers?: boolean;
  showProjected?: boolean;
  /** Draw the measuring graphics of the values of a shape being drawn (the look "Maßlinie"). Default true; the look "Etikett" leaves them out. */
  liveDimensions?: boolean;
}
export type SketchHit =
  | { kind: "point"; id: string }
  | { kind: "line"; id: string; u: number; v: number }
  | { kind: "circle"; id: string; u: number; v: number }
  /** An arc: a projected arc of a sketch on a body face (an id starting with @edge:; no reference of constraints itself, its end points and centre are), or an arc of the sketch itself (id r<n>). */
  | { kind: "arc"; id: string; u: number; v: number }
  | { kind: "ellipse"; id: string; u: number; v: number }
  /** An elliptical arc (id u<n>): picked on the arc only, not on the rest of its ellipse. */
  | { kind: "ellipseArc"; id: string; u: number; v: number }
  | { kind: "spline"; id: string; u: number; v: number }
  | { kind: "conic"; id: string; u: number; v: number }
  /** A text (id t<n>): picked on its outlines. */
  | { kind: "text"; id: string; u: number; v: number }
  | { kind: "dimension"; id: string }
  | { kind: "region"; key: string }
  | { kind: "origin" }
  | { kind: "axis"; axis: "u" | "v" };
/** How a live value of a shape being drawn is shown: the active field (the one that is typed into), the others, or a wrong value. */
export type LiveTone = "active" | "quiet" | "invalid";
/**
 * The measuring graphics of one value of the shape being drawn: the same extension lines, dimension line and arrowheads,
 * or arc, that the finished dimension gets. Distances in pixels are turned into mm with the current scale, so the offset
 * from the edge is the same at every zoom and never depends on other dimensions.
 */
export type LiveDimension =
  /** A length between a and b, the dimension line `offsetPx` away from them towards the unit direction n. */
  | { shape: "linear"; a: [number, number]; b: [number, number]; n: [number, number]; offsetPx: number }
  /** An angle at `vertex` from direction `start` (radians) through `sweep`; `reach` is how far the two rays run (mm). */
  | { shape: "angle"; vertex: [number, number]; start: number; sweep: number; radiusPx: number; reach: [number, number] }
  /** The diameter of a circle, measured along the unit direction `dir` (towards the pointer). */
  | { shape: "diameter"; c: [number, number]; r: number; dir: [number, number] };
export interface LiveDimensionItem { id: string; tone: LiveTone; dim: LiveDimension }
/** A snap point on a curve: a fraction of its length (line, arc, elliptical arc), a quarter point (circle) or the end of an axis (ellipse), in sketch coordinates (mm). */
export interface FractionMark { u: number; v: number }
/**
 * The automatic snap points of the curve the pointer is near, for the drawing tools: all of its marks (shown quietly) and the one the
 * pointer is within the fixed pixel tolerance of (the point a click would take). `active` is one of `marks`, or null when the pointer
 * is near the curve but not near a mark. Nothing is offered while an existing point or the origin is under the pointer (those win).
 */
export interface FractionSnap {
  curve: string;
  kind: "line" | "circle" | "arc" | "ellipse" | "ellipseArc" | "spline" | "conic";
  marks: FractionMark[];
  active: FractionMark | null;
}
export interface SketchPreview {            // tool rubber band, sketch coordinates in mm
  /** A line of the rubber band; `centerline` draws it dash-dot like a centre line (it is a construction line then too). */
  lines?: { a: [number, number]; b: [number, number]; construction?: boolean; centerline?: boolean }[];
  circles?: { c: [number, number]; r: number; construction?: boolean }[];
  /** Arcs of the rubber band: counter-clockwise from `start` to `end` (radians) around c. */
  arcs?: { c: [number, number]; r: number; start: number; end: number; construction?: boolean }[];
  /** Ellipses of the rubber band: major radius `a` along the direction `angle` (radians), minor radius `b` across it. */
  ellipses?: { c: [number, number]; a: number; b: number; angle: number; construction?: boolean }[];
  /** Elliptical arcs of the rubber band: the ellipse as above, counter-clockwise from the ellipse parameter `start` to `end` (radians, see ellipsePoint in curves.ts). */
  ellipseArcs?: { c: [number, number]; a: number; b: number; angle: number; start: number; end: number; construction?: boolean }[];
  /** Everything else the rubber band shows as a line of sampled points (splines, conics, text outlines); closed: the last point joins the first. */
  polylines?: { points: [number, number][]; closed?: boolean; construction?: boolean }[];
  points?: [number, number][];
  /**
   * What the click would take away (the piece trim cuts off): drawn as a gap in the view colour with a dashed line in the error colour on it,
   * so it reads as "this goes" over the sketch's own line colours. Only the shapes of the lists above; points, hints and marks are not used here.
   */
  removing?: Pick<SketchPreview, "lines" | "circles" | "arcs" | "ellipses" | "ellipseArcs" | "polylines">;
  hints?: { kind: "horizontal" | "vertical" | "coincident" | "onCurve" | "tangent" | "perpendicular" | "parallel"; at: [number, number] }[];
  guides?: { a: [number, number]; b: [number, number] }[];   // dashed alignment guides
  /** The snap points of the curve under the pointer: quiet dots, the one a click would take larger. */
  marks?: { at: [number, number]; active: boolean }[];
  /** Thin dashed extension hints (the imagined sharp corner of a rounded corner: from the ends of the rounding to the corner); own look, see the layer. */
  extensions?: { a: [number, number]; b: [number, number] }[];
  /** The guides of a dimension that is dragged: thin dashed lines through what its number rests on (the row of a neighbour, its number); a look of their own, see the layer. */
  dimensionGuides?: { a: [number, number]; b: [number, number] }[];
  /** The dimension being placed: drawn with the graphics of a real dimension (extension lines, dimension line, arrowheads, angle arc). */
  dimension?: { kind: DimensionKind; refs: string[]; reverse?: boolean[]; label: [number, number] };
  /** The values of the shape being drawn, each with its measuring graphics; the layer reports where their texts go (liveAnchors). */
  live?: LiveDimensionItem[];
}
export interface ScreenAnchor { id: string; x: number; y: number; angle?: number }   // CSS px inside the viewport element
export interface SketchLayer {
  setSketch(view: SketchView | null, options: SketchLayerOptions): void;
  setPreview(preview: SketchPreview | null): void;
  setHover(hit: SketchHit | null): void;
  setSelection(ids: string[]): void;
  /**
   * Lights up several elements at once in the hover look (what a hovered constraint symbol refers to): point, curve, dimension and region ids.
   * Ids already selected keep the selection look; an empty list switches it off. Optional so test fakes need not implement it.
   */
  setRelated?(ids: readonly string[]): void;
  /** The id of the element under the pointer (what setHover got), null when none; the overlay emphasises that element's symbols. Subscribers are told when it changes. */
  hoveredId?(): string | null;
  pick(x: number, y: number, tolerancePx?: number): SketchHit | null;   // priority: point > dimension > line/circle/arc > region > origin/axis
  /**
   * The ids of the curves, points and regions the display checkboxes of the palette leave out now (see display.ts); they are neither drawn nor picked.
   * Optional so test fakes need not implement it.
   */
  hiddenIds?(): ReadonlySet<string>;
  /** The automatic snap points (25, 50, 75 % of a line, arc or elliptical arc, the quarter points of a circle, the axis ends of an ellipse) of the curve near the pixel; null when no curve is near. */
  snapFractions(x: number, y: number): FractionSnap | null;
  /**
   * The imagined sharp corner of a rounded corner near the pixel (see corners.ts); null when none is near or an existing point wins. Optional so
   * test fakes need not implement it.
   */
  snapCorner?(x: number, y: number): CornerSnap | null;
  toSketch(x: number, y: number): { u: number; v: number } | null;
  toScreen(u: number, v: number): { x: number; y: number };
  pxPerMm(): number;
  dimensionAnchors(): ScreenAnchor[];    // where the UI puts the HTML value labels and input boxes
  liveAnchors(): ScreenAnchor[];         // where the UI puts the value of each live dimension (id of the item) while a shape is drawn
  constraintAnchors(): ScreenAnchor[];   // where the UI puts the HTML constraint glyphs (beside their entity, no overlaps)
  subscribe(listener: () => void): () => void;   // after camera or sketch changes, so HTML overlays can follow
  alignToSketch(animate?: boolean): void;        // eye on the plane normal, sketch u to the right, v up
  /**
   * Brings the elements (point, line and circle ids) into sight: the view pans to their middle, zooms out only when they do not
   * fit and in only when they would be tiny, and keeps its orientation; animated, no animation with reduced motion. False when
   * none of the ids is in the sketch.
   */
  focusOn(ids: readonly string[], animate?: boolean): boolean;
}
