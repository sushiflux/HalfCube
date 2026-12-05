// The base of the two spline tools (fit points, control points): a click places the next point, the rubber band is the curve through the
// points so far and the pointer, and the spline is finished by a double click on the last point or by Enter. Esc, or the right mouse button,
// throws the points away (nothing is in the sketch before the spline is finished). This is a tool with a variable number of points, so it
// does not fit MultiPointTool, whose shapes take a fixed number of clicks.
//
// Finishing by Enter needs the sketch session to pass the key on: the session calls `finish()` of a tool that has one when Enter is pressed
// and no field is open (screens/sketch/session.ts, key()). A double click is recognised here by the tool itself (two presses within
// DOUBLE_CLICK_MS and DRAG_DRAW_PX of each other): the second press does not place another point.
import type { SketchPreview } from "../../viewport/sketch/types.ts";
import { chordKnots, controlDegree, controlKnots, evaluateSpline, fitMults, interpolateNatural, type SplineData, type Vec } from "../../model/spline-math.ts";
import { distance, type P } from "./geometry.ts";
import { anchorOf, type Anchor } from "./snap.ts";
import { BaseTool, type CursorSpot, type Pointer } from "./tool.ts";
import { DRAG_DRAW_PX, EPSILON_MM } from "./two-point-tool.ts";

/** Two presses this close in time (ms) and place (CSS px) are a double click. */
export const DOUBLE_CLICK_MS = 400;
/** The rubber band is drawn with this many segments per span between two points. */
const SEGMENTS_PER_SPAN = 16;

const vec = (p: P): Vec => ({ x: p[0], y: p[1] });

/** The curve through fit points with natural ends as a list of points to draw, or null while there are too few or two are on one place. */
export function fitPolyline(points: readonly P[]): [number, number][] | null {
  if (points.length < 2) return null;
  try {
    const at = points.map(vec);
    const knots = chordKnots(at);
    const data: SplineData = { degree: 3, poles: interpolateNatural(at, knots), knots, mults: fitMults(at.length) };
    const total = (at.length - 1) * SEGMENTS_PER_SPAN;
    const last = knots[knots.length - 1]!;
    return Array.from({ length: total + 1 }, (_, i) => {
      const p = evaluateSpline(data, (last * i) / total, 0)[0]!;
      return [p.x, p.y];
    });
  } catch {
    return null;
  }
}

/** The curve over control points (degree 3, less with fewer points) as a list of points to draw, or null while there are fewer than three. */
export function controlPolyline(points: readonly P[], degree = 3): [number, number][] | null {
  if (points.length < 3) return null;
  const d = controlDegree(points.length, degree);
  const { knots, mults } = controlKnots(points.length, d);
  const data: SplineData = { degree: d, poles: points.map(vec), knots, mults };
  const total = Math.max(1, points.length - 1) * SEGMENTS_PER_SPAN;
  const last = knots[knots.length - 1]!;
  return Array.from({ length: total + 1 }, (_, i) => {
    const p = evaluateSpline(data, (last * i) / total, 0)[0]!;
    return [p.x, p.y];
  });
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
  /** Sends the finished spline to the editor and resets the tool. */
  protected abstract commit(): Promise<void>;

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

  override cursorAt(): CursorSpot | null {
    if (!this.cursor) return null;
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

  /** Whether the straight segments between the points are shown dashed (the control polygon of a control point spline). */
  protected readonly showsGuides: boolean = false;

  /** A press: the next point, or, as the second press of a double click, the end of the spline. */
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

  /** Enter or the double click: finishes the spline when it has enough points, and does nothing before that. */
  async finish(): Promise<void> {
    if (this.working || this.anchors.length < this.minPoints) return;
    if (this.ctx.editor.grouping) return;
    this.working = true;
    try {
      await this.commit();
    } finally {
      this.working = false;
    }
  }
}
