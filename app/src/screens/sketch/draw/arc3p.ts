// The three point arc: the start, the end and a third point the arc passes through. The circle through the three points gives the centre; the
// sketch stores the arc counter-clockwise, so an arc the user went round clockwise is stored from the second point to the first.
import { arcThrough, type Pt } from "../../../model/arc-math.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { arcPreview, sameSpot, tup } from "../arc-tool-parts.ts";
import { MultiPointTool } from "../multi-point-tool.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    arc3p: true;
  }
  interface DrawPromptIds {
    arc3pStart: true;
    arc3pEnd: true;
    arc3pThrough: true;
  }
}

export class Arc3PTool extends MultiPointTool {
  readonly id = "arc3p" as const;
  protected readonly clicks = 3;

  prompt(): PromptId {
    return this.anchors.length === 0 ? "arc3pStart" : this.anchors.length === 1 ? "arc3pEnd" : "arc3pThrough";
  }

  /** The arc through the start, the end and the third point (the pointer until it is clicked). */
  private arc() {
    const first = this.anchorAt(0);
    const second = this.anchorAt(1);
    const via = this.anchorAt(2);
    if (!first || !second || !via) return null;
    return arcThrough(first.at, second.at, via.at);
  }

  override preview(): SketchPreview | null {
    const points = this.anchors.map((a) => tup(a.at));
    if (points.length === 0) return null;
    const hints = this.anchorHints();
    const arc = this.arc();
    if (arc) {
      const first = this.anchors[0]!.at;
      const second = this.anchorAt(1)!.at;
      const [from, to]: [Pt, Pt] = arc.startsAt === "first" ? [first, second] : [second, first];
      return { arcs: [arcPreview(arc.center, from, to)], points, hints };
    }
    // Before the third point: the chord the arc will stand on (a dashed guide), or nothing while the pointer is on the start.
    const tail = this.pointerAt();
    const chord = this.anchors.length === 1 ? tail : this.anchors[1]!.at;
    return chord ? { lines: [{ a: points[0]!, b: tup(chord), construction: true }], points, hints } : { points, hints };
  }

  protected async commit(): Promise<void> {
    const [first, second] = this.anchors;
    const via = this.anchorAt(2);
    if (!first || !second || !via) return;
    const arc = arcThrough(first.at, second.at, via.at);
    // The same point twice, or three points on a line: no arc. The last click is taken back, so the user can set it again.
    if (!arc || sameSpot(first, second)) {
      this.anchors = this.anchors.slice(0, 2);
      return;
    }
    const [start, end] = arc.startsAt === "first" ? [first, second] : [second, first];
    const outcome = await this.ctx.run({ kind: "arc3p" }, () =>
      this.ctx.editor.addShape("arc", { center: { x: arc.center[0], y: arc.center[1] }, start: start.input, end: end.input }),
    );
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const arc3p: DrawToolModule<"arc3p"> = {
  id: "arc3p",
  glyph: "toolArc3P",
  draws: true,
  order: 40,
  repeatable: true,
  toolbar: { group: "create", family: "arc" },
  create: (ctx) => new Arc3PTool(ctx),
};

export default arc3p;
