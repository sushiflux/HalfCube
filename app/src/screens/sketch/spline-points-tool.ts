// The base of the two spline tools (fit points, control points): a click places the next point, the rubber band is the curve through the
// points so far and the pointer, and the spline is finished by a double click on the last point or by Enter. Esc, or the right mouse button,
// throws the points away (nothing is in the sketch before the spline is finished). This is a tool with a variable number of points, so it
// does not fit MultiPointTool, whose shapes take a fixed number of clicks.
//
// From three points on the pointer snaps to the first point: the rubber band then shows the closed curve, smooth there like everywhere else, and a
// click ends the spline as a closed one. Enter and the double click always end it open.
//
// Finishing by Enter needs the sketch session to pass the key on: the session calls `finish()` of a tool that has one when Enter is pressed
// and no field is open (screens/sketch/session.ts, key()). A double click is recognised here by the tool itself (two presses within
// DOUBLE_CLICK_MS and DRAG_DRAW_PX of each other): the second press does not place another point.
import type { SketchPreview } from "../../viewport/sketch/types.ts";
import {
  chordKnots,
  closedControlDegree,
  closedControlKnots,
  closedKnots,
  closedMults,
  controlDegree,
  controlKnots,
  evaluateSpline,
  fitMults,
  interpolateClosed,
  interpolateNatural,
  MIN_CLOSED_POINTS,
  type SplineData,
  type Vec,
} from "../../model/spline-math.ts";
import { FRACTION_SNAP_PX } from "../../viewport/sketch/fractions.ts";
import { distance, type P } from "./geometry.ts";
import { anchorOf, type Anchor } from "./snap.ts";
import { BaseTool, type CursorSpot, type Pointer } from "./tool.ts";
import { DRAG_DRAW_PX, EPSILON_MM } from "./two-point-tool.ts";

/** Two presses this close in time (ms) and place (CSS px) are a double click. */
export const DOUBLE_CLICK_MS = 400;
/** The rubber band is drawn with this many segments per span between two points. */
const SEGMENTS_PER_SPAN = 16;

const vec = (p: P): Vec => ({ x: p[0], y: p[1] });

/** The whole curve (its knots start at 0) as a list of points to draw. */
function sampled(data: SplineData, spans: number): [number, number][] {
  const total = Math.max(1, spans) * SEGMENTS_PER_SPAN;
  const last = data.knots[data.knots.length - 1]!;
  return Array.from({ length: total + 1 }, (_, i) => {
    const p = evaluateSpline(data, (last * i) / total, 0)[0]!;
    return [p.x, p.y];
  });
}

/** The curve through fit points with natural ends as a list of points to draw, or null while there are too few or two are on one place. */
export function fitPolyline(points: readonly P[]): [number, number][] | null {
  if (points.length < 2) return null;
  try {
    const at = points.map(vec);
    const knots = chordKnots(at);
    return sampled({ degree: 3, poles: interpolateNatural(at, knots), knots, mults: fitMults(at.length) }, at.length - 1);
  } catch {
    return null;
  }
}

/** The closed curve through fit points, smooth all round, or null while there are fewer than three or two neighbours are on one place. */
export function closedFitPolyline(points: readonly P[]): [number, number][] | null {
  if (points.length < MIN_CLOSED_POINTS) return null;
  try {
    const at = points.map(vec);
    const knots = closedKnots(at);
    return sampled({ degree: 3, poles: interpolateClosed(at, knots), knots, mults: closedMults(at.length), periodic: true }, at.length);
  } catch {
    return null;
  }
}

/** The curve over control points (degree 3, less with fewer points) as a list of points to draw, or null while there are fewer than three. */
export function controlPolyline(points: readonly P[], degree = 3): [number, number][] | null {
  if (points.length < 3) return null;
  const d = controlDegree(points.length, degree);
  const { knots, mults } = controlKnots(points.length, d);
  return sampled({ degree: d, poles: points.map(vec), knots, mults }, points.length - 1);
}

/** The closed curve over control points (degree 3), or null while there are fewer than three. */
export function closedControlPolyline(points: readonly P[]): [number, number][] | null {
  if (points.length < MIN_CLOSED_POINTS) return null;
  return sampled({ degree: closedControlDegree(points.length), poles: points.map(vec), ...closedControlKnots(points.length), periodic: true }, points.length);
}

export abstract class SplinePointsTool extends BaseTool {
  /** Fewest points a spline of this tool has; finishing with fewer does nothing. */
  protected abstract readonly minPoints: number;
  /** The points placed so far, in the order they were clicked. */
  protected anchors: Anchor[] = [];
  protected cursor: Pointer | null = null;
  /** The clock a double click is measured with (ms); a test sets its own. */
  clock: () => number = () => Date.now();
  private lastPress: { x: number; y: number; at: number } | null = null;
  private working = false;

  /** The curve the rubber band shows for these points (the placed ones and the pointer), or null while there is none. */
  protected abstract curve(points: readonly P[]): [number, number][] | null;
  /** The closed curve through the placed points, or null while there is none. */
  protected abstract closedCurve(points: readonly P[]): [number, number][] | null;
  /** Sends the finished spline to the editor and resets the tool. */
  protected abstract commit(closed: boolean): Promise<void>;

  inProgress(): boolean {
    return this.anchors.length > 0;
  }

  reset(): void {
    this.anchors = [];
    this.lastPress = null;
  }

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
  }

  /** Whether a click here closes the spline: it has enough points and the pointer is on the first one, as near as for any snap point. */
  private closes(pointer: Pointer | null): boolean {
    const first = this.anchors[0];
    if (!pointer || !first || this.anchors.length < MIN_CLOSED_POINTS) return false;
    const under = anchorOf(pointer, this.ctx.view());
    if (under.ref !== undefined) return under.ref === first.ref;
    return distance(pointer.at, first.at) * this.ctx.pxPerMm() <= FRACTION_SNAP_PX;
  }

  /** What the hint says once there is a first point: the next point, from three points on also how to close, on the first point that a click closes. */
  protected stage(): "next" | "close" | "closing" {
    if (this.anchors.length < MIN_CLOSED_POINTS) return "next";
    return this.closes(this.cursor) ? "closing" : "close";
  }

  override cursorAt(): CursorSpot | null {
    if (!this.cursor) return null;
    if (this.closes(this.cursor)) return { at: this.anchors[0]!.at, snapped: true };
    const anchor = anchorOf(this.cursor, this.ctx.view());
    return { at: anchor.at, snapped: anchor.kind !== "free" };
  }

  /** Where the pointer is in the sketch, snapped like a click would be. */
  private pointerAt(): P | null {
    return this.cursor ? anchorOf(this.cursor, this.ctx.view()).at : null;
  }

  override preview(): SketchPreview | null {
    if (this.anchors.length === 0) return null;
    const placed = this.anchors.map((a): [number, number] => [a.at[0], a.at[1]]);
    const hints: NonNullable<SketchPreview["hints"]> = [];
    for (const a of this.anchors) {
      const at: [number, number] = [a.at[0], a.at[1]];
      if (a.kind === "origin" || a.kind === "point") hints.push({ kind: "coincident", at });
      else if (a.kind === "curve") hints.push({ kind: "onCurve", at });
    }
    if (this.closes(this.cursor)) return this.closedPreview(placed, hints);
    const pointer = this.pointerAt();
    const last = this.anchors[this.anchors.length - 1]!;
    // The pointer counts as the next point once it has left the last one.
    const through = pointer && distance(pointer, last.at) > EPSILON_MM ? [...this.anchors.map((a) => a.at), pointer] : this.anchors.map((a) => a.at);
    const curve = this.curve(through);
    // The straight segments from point to point: a dashed control polygon under a control point spline, the stand-in line until a fit point
    // spline has a curve.
    const segments = through.slice(1).map((b, i) => ({ a: [through[i]![0], through[i]![1]] as [number, number], b: [b[0], b[1]] as [number, number] }));
    const polylines = curve ? { polylines: [{ points: curve }] } : {};
    if (this.showsGuides) return { points: placed, hints, ...polylines, guides: segments };
    return { points: placed, hints, ...(curve ? polylines : { lines: segments }) };
  }

  /** The rubber band while the pointer is on the first point: the closed curve, and for control points their closed polygon. */
  private closedPreview(placed: [number, number][], hints: NonNullable<SketchPreview["hints"]>): SketchPreview {
    const first = placed[0]!;
    if (!hints.some((h) => h.kind === "coincident" && h.at[0] === first[0] && h.at[1] === first[1])) hints.push({ kind: "coincident", at: first });
    const curve = this.closedCurve(this.anchors.map((a) => a.at));
    const polylines = curve ? { polylines: [{ points: curve }] } : {};
    const guides = this.showsGuides ? { guides: placed.map((a, i) => ({ a, b: placed[(i + 1) % placed.length]! })) } : {};
    return { points: placed, hints, ...polylines, ...guides };
  }

  /** Whether the straight segments between the points are shown dashed (the control polygon of a control point spline). */
  protected readonly showsGuides: boolean = false;

  /** A press: the next point, on the first point the end of the spline as a closed one, or, as the second press of a double click, its open end. */
  override async down(pointer: Pointer): Promise<void> {
    if (this.working || this.ctx.editor.grouping) return;
    this.cursor = pointer;
    const now = this.clock();
    const before = this.lastPress;
    this.lastPress = { x: pointer.x, y: pointer.y, at: now };
    if (before && this.anchors.length > 0 && now - before.at <= DOUBLE_CLICK_MS && Math.hypot(pointer.x - before.x, pointer.y - before.y) <= DRAG_DRAW_PX) {
      this.lastPress = null;
      await this.finish();
      return;
    }
    if (this.closes(pointer)) {
      await this.end(true);
      return;
    }
    const anchor = anchorOf(pointer, this.ctx.view());
    if (!this.accepts(anchor)) return;
    this.anchors = [...this.anchors, anchor];
  }

  /** A point is placed only once: not on a point the spline uses already (a point of the sketch twice would be two knots at one place), not on the last one. */
  private accepts(anchor: Anchor): boolean {
    if (anchor.ref !== undefined && this.anchors.some((a) => a.ref === anchor.ref)) return false;
    const last = this.anchors[this.anchors.length - 1];
    return !last || distance(anchor.at, last.at) > EPSILON_MM;
  }

  /** Enter or the double click: finishes the spline, open, when it has enough points, and does nothing before that. */
  finish(): Promise<void> {
    return this.end(false);
  }

  private async end(closed: boolean): Promise<void> {
    if (this.working || this.anchors.length < this.minPoints) return;
    if (this.ctx.editor.grouping) return;
    this.working = true;
    try {
      await this.commit(closed);
    } finally {
      this.working = false;
    }
  }
}
