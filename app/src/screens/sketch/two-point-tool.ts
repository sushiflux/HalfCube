// The base of the tools that draw by two points (start, then end) and accept typed values while the rubber band follows the
// pointer: line, rectangle and circle. Click-click and press-drag-release both work. Snapping goes to existing points, the origin
// and curves only (snap.ts).
import type { SketchPreview } from "../../viewport/sketch/types.ts";
import { anchorOf, type Anchor } from "./snap.ts";
import { BaseTool, type CursorSpot, type Pointer } from "./tool.ts";
import type { P } from "./geometry.ts";
import type { TypedFields } from "./typed-fields.ts";

/** Press-drag-release counts as a drawing gesture when the pointer moved at least this far (CSS px). */
export const DRAG_DRAW_PX = 6;
export const EPSILON_MM = 1e-6;

export abstract class TwoPointTool extends BaseTool {
  declare readonly typed: TypedFields;
  protected start: Anchor | null = null;
  protected cursor: Pointer | null = null;
  private pressed: { x: number; y: number } | null = null;
  private working = false;

  inProgress(): boolean {
    return this.start !== null;
  }

  reset(): void {
    this.start = null;
    this.pressed = null;
    this.typed.close();
  }

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
  }

  /** Every tool that draws by two points shows the square, on the snapped point while the pointer snaps and on the pointer otherwise. */
  override cursorAt(): CursorSpot | null {
    if (!this.cursor) return null;
    const anchor = anchorOf(this.cursor, this.ctx.view());
    return { at: anchor.at, snapped: anchor.kind !== "free" };
  }

  /**
   * The hint at the start while it sits on the origin, an existing point or a curve: the shape will be bound to it, and the user sees
   * that before the second click. `onlyOrigin` leaves points and curves out (a line chain starts every segment on the point it just made).
   */
  protected startHints(onlyOrigin = false): NonNullable<SketchPreview["hints"]> {
    const start = this.start;
    if (!start) return [];
    const at: [number, number] = [start.at[0], start.at[1]];
    if (start.kind === "origin") return [{ kind: "coincident", at }];
    if (onlyOrigin) return [];
    if (start.kind === "point") return [{ kind: "coincident", at }];
    if (start.kind === "curve") return [{ kind: "onCurve", at }];
    return [];
  }

  /** Where the pointer is in the sketch, snapped like the end of the shape (null before the first move). */
  protected pointerAt(): P | null {
    return this.cursor ? anchorOf(this.cursor, this.ctx.view()).at : null;
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    this.cursor = pointer;
    if (!this.start) {
      this.start = anchorOf(pointer, this.ctx.view());
      this.pressed = { x: pointer.x, y: pointer.y };
      return;
    }
    this.pressed = null;
    await this.place();
  }

  override async up(pointer: Pointer): Promise<void> {
    const pressed = this.pressed;
    this.pressed = null;
    if (!pressed || !this.start || this.working) return;
    if (Math.hypot(pointer.x - pressed.x, pointer.y - pressed.y) < DRAG_DRAW_PX) return;
    this.cursor = pointer;
    await this.place();
  }

  override async commitTyped(): Promise<void> {
    if (!this.start || this.working || !this.typed.hasValues) return;
    await this.place();
  }

  private async place(): Promise<void> {
    // A command is running (its undo group is open): the click or Enter is ignored and the rubber band stays, so the
    // user can confirm again a moment later. Committing now would join the command's undo step, or the rectangle's own
    // group would throw.
    if (this.ctx.editor.grouping) return;
    this.working = true;
    try {
      await this.commit();
    } finally {
      this.working = false;
    }
  }

  /** Sends the element to the editor and resets or continues the tool. */
  protected abstract commit(): Promise<void>;
}
