// The three point circle tool: three points on the circle. After the second point the circle through the pointer is shown. No value is typed
// and no dimension is made (the three points fix the circle).
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { circumcircle } from "../../../model/sketch-shapes/circle3p.ts";
import { MultiPointTool } from "../multi-point-tool.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    circle3p: true;
  }
  interface DrawPromptIds {
    circle3pFirst: true;
    circle3pSecond: true;
    circle3pThird: true;
  }
}

export class Circle3pTool extends MultiPointTool {
  readonly id = "circle3p" as const;
  protected readonly clicks = 3;

  prompt(): PromptId {
    return this.anchors.length === 0 ? "circle3pFirst" : this.anchors.length === 1 ? "circle3pSecond" : "circle3pThird";
  }

  override preview(): SketchPreview | null {
    const set = this.anchors;
    if (set.length === 0) return null;
    const hints = this.anchorHints();
    const points = set.map((a): [number, number] => [a.at[0], a.at[1]]);
    const pointer = this.anchorAt(set.length);
    if (set.length === 1 && pointer) return { lines: [{ a: points[0]!, b: [pointer.at[0], pointer.at[1]] }], points, hints };
    if (set.length === 2 && pointer) {
      const round = circumcircle({ x: set[0]!.at[0], y: set[0]!.at[1] }, { x: set[1]!.at[0], y: set[1]!.at[1] }, { x: pointer.at[0], y: pointer.at[1] });
      if (round) return { circles: [{ c: [round.x, round.y], r: round.r }], points: [...points, [pointer.at[0], pointer.at[1]]], hints };
    }
    return { points, hints };
  }

  protected async commit(): Promise<void> {
    const [a, b, c] = this.anchors;
    if (!a || !b || !c) {
      this.reset();
      return;
    }
    const outcome = await this.ctx.run({ kind: "circle3p" }, () => this.ctx.editor.addShape("circle3p", { p1: a.input, p2: b.input, p3: c.input }));
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const circle3p: DrawToolModule<"circle3p"> = {
  id: "circle3p",
  glyph: "toolCircle3P",
  draws: true,
  order: 32,
  repeatable: true,
  toolbar: { group: "create", family: "circle" },
  create: (ctx) => new Circle3pTool(ctx),
};

export default circle3p;
