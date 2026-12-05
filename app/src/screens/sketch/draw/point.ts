// The point tool: one click places a point (free, on the origin, on a projected corner or on a curve, whatever the pointer snaps to).
// A click on a point that is in the sketch already places nothing: the pointer then shows the existing point and the tool waits.
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { anchorOf, type Anchor } from "../snap.ts";
import { BaseTool, type CursorSpot, type DrawToolModule, type Pointer, type PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    point: true;
  }
  interface DrawPromptIds {
    pointPlace: true;
  }
}

export class PointTool extends BaseTool {
  readonly id = "point" as const;
  private cursor: Pointer | null = null;
  private working = false;

  /** A click places the point at once, so there is never a half-made one to cancel. */
  inProgress(): boolean {
    return false;
  }

  prompt(): PromptId {
    return "pointPlace";
  }

  reset(): void {
    /* nothing is kept between clicks */
  }

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
  }

  private anchor(): Anchor | null {
    return this.cursor ? anchorOf(this.cursor, this.ctx.view()) : null;
  }

  override cursorAt(): CursorSpot | null {
    const anchor = this.anchor();
    return anchor ? { at: anchor.at, snapped: anchor.kind !== "free" } : null;
  }

  override preview(): SketchPreview | null {
    const anchor = this.anchor();
    if (!anchor) return null;
    const at: [number, number] = [anchor.at[0], anchor.at[1]];
    const hints: NonNullable<SketchPreview["hints"]> = [];
    if (anchor.kind === "origin") hints.push({ kind: "coincident", at });
    if (anchor.kind === "curve") hints.push({ kind: "onCurve", at });
    return hints.length > 0 ? { hints } : null;
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working || this.ctx.editor.grouping) return;
    this.cursor = pointer;
    const anchor = anchorOf(pointer, this.ctx.view());
    // A point that exists already: nothing new to place there.
    if (anchor.kind === "point") return;
    this.working = true;
    try {
      const outcome = await this.ctx.run({ kind: "point" }, () => this.ctx.editor.addShape("point", { at: anchor.input }));
      if (outcome.ok) this.ctx.done();
    } finally {
      this.working = false;
    }
  }
}

const point: DrawToolModule<"point"> = {
  id: "point",
  glyph: "toolPoint",
  draws: true,
  order: 78,
  repeatable: true,
  toolbar: { group: "create", family: "mark" },
  create: (ctx) => new PointTool(ctx),
};

export default point;
