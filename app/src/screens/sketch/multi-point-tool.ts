// The base of the tools that draw by a fixed number of clicks (a three point arc, a three point circle, a conic ...) with the rubber band
// following the pointer after the first one. It generalises two-point-tool.ts (line, rectangle, circle: start, then end): the points the
// user has clicked are kept as anchors (snap.ts: onto an existing point, the origin, a snap point or a curve, or free); when the last one is
// in, the tool commits. A tool that takes a variable number of points (a spline: points until Enter) does not fit this and is its own tool.
//
// Press-drag-release works for the first two points like in the two-point tools: pressing at the first point and releasing after a drag sets
// the second point; the shape then waits for the next click. Typed values are the tool's own business (it owns its TypedFields): Enter
// commits when only the last point is still missing (commitTyped), and the last point is then where the pointer is.
import type { SketchPreview } from "../../viewport/sketch/types.ts";
import { DRAG_DRAW_PX } from "./two-point-tool.ts";
import { anchorOf, type Anchor } from "./snap.ts";
import { BaseTool, type CursorSpot, type Pointer } from "./tool.ts";
import type { P } from "./geometry.ts";

export abstract class MultiPointTool extends BaseTool {
  /** How many points the shape takes: the tool commits when this many are set (at least 2). */
  protected abstract readonly clicks: number;
  /** The points set so far, in the order they were clicked. */
  protected anchors: Anchor[] = [];
  protected cursor: Pointer | null = null;
  private pressed: { x: number; y: number } | null = null;
  private working = false;

  inProgress(): boolean {
    return this.anchors.length > 0;
  }

  reset(): void {
    this.anchors = [];
    this.pressed = null;
    this.typed?.close();
  }

  /** Every point is set (the tool commits at once; this is only true while the commit runs). */
  protected get complete(): boolean {
    return this.anchors.length >= this.clicks;
  }

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
  }

  /** The square pointer: on the snapped point while the pointer snaps, on the pointer otherwise. */
  override cursorAt(): CursorSpot | null {
    if (!this.cursor) return null;
    const anchor = anchorOf(this.cursor, this.ctx.view());
    return { at: anchor.at, snapped: anchor.kind !== "free" };
  }

  /** The anchor the pointer is at now (snapped like a click would be), or null before the first move. */
  protected pointerAnchor(): Anchor | null {
    return this.cursor ? anchorOf(this.cursor, this.ctx.view()) : null;
  }

  /** Where the pointer is in the sketch, snapped like a click. */
  protected pointerAt(): P | null {
    return this.pointerAnchor()?.at ?? null;
  }

  /**
   * The anchor of the shape's i-th point: the one that was set, or for the first point not set yet (index = number set) the pointer. Null when
   * there is neither. This is what a rubber band and a commit with typed values read, so the point the pointer is on counts as set.
   */
  protected anchorAt(index: number): Anchor | null {
    return this.anchors[index] ?? (index === this.anchors.length ? this.pointerAnchor() : null);
  }

  /** The positions of the points set and the pointer after them: what a rubber band is drawn through. */
  protected rubberPoints(): P[] {
    const tail = this.pointerAt();
    return [...this.anchors.map((a) => a.at), ...(tail ? [tail] : [])];
  }

  /**
   * What the points set bind the shape to, shown before the next click: a point on the origin or on an existing point gets the coincident
   * hint, one on a curve the on-curve hint. onlyOrigin leaves points and curves out.
   */
  protected anchorHints(onlyOrigin = false): NonNullable<SketchPreview["hints"]> {
    const hints: NonNullable<SketchPreview["hints"]> = [];
    for (const a of this.anchors) {
      const at: [number, number] = [a.at[0], a.at[1]];
      if (a.kind === "origin") hints.push({ kind: "coincident", at });
      else if (onlyOrigin) continue;
      else if (a.kind === "point") hints.push({ kind: "coincident", at });
      else if (a.kind === "curve") hints.push({ kind: "onCurve", at });
    }
    return hints;
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    this.cursor = pointer;
    this.anchors = [...this.anchors, anchorOf(pointer, this.ctx.view())];
    // Only the very first press can turn into a drag (the release then sets the second point).
    this.pressed = this.anchors.length === 1 ? { x: pointer.x, y: pointer.y } : null;
    if (this.complete) await this.place();
  }

  override async up(pointer: Pointer): Promise<void> {
    const pressed = this.pressed;
    this.pressed = null;
    if (!pressed || this.anchors.length !== 1 || this.working) return;
    if (Math.hypot(pointer.x - pressed.x, pointer.y - pressed.y) < DRAG_DRAW_PX) return;
    this.cursor = pointer;
    this.anchors = [...this.anchors, anchorOf(pointer, this.ctx.view())];
    if (this.complete) await this.place();
  }

  /** Enter with typed values: commits when only the last point is missing (the pointer stands for it). */
  override async commitTyped(): Promise<void> {
    if (this.working || this.anchors.length !== this.clicks - 1 || !this.typed?.hasValues) return;
    await this.place();
  }

  private async place(): Promise<void> {
    // A command is running (its undo group is open): the click or Enter is ignored and the rubber band stays, so the user can confirm again a
    // moment later. Committing now would join the command's undo step, or the shape's own group would throw.
    if (this.ctx.editor.grouping) {
      // The click that completed the shape is not kept: the last point is set again by the next click.
      if (this.complete) this.anchors = this.anchors.slice(0, this.clicks - 1);
      return;
    }
    this.working = true;
    try {
      await this.commit();
    } finally {
      this.working = false;
    }
  }

  /** Sends the shape to the editor and resets or continues the tool (the points are in anchors; with typed values the last one is anchorAt(clicks - 1)). */
  protected abstract commit(): Promise<void>;
}
