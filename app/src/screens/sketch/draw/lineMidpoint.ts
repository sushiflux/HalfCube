// The line tool that starts in the middle: the middle point first, then one end; the other end is its mirror image. The length (of the whole
// line) and the angle can be typed.
import type { P } from "../geometry.ts";
import type { Anchor } from "../snap.ts";
import { SegmentTool, type SegmentEnd } from "../segment-tool.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    lineMidpoint: true;
  }
  interface DrawPromptIds {
    lineMidpointStart: true;
    lineMidpointEnd: true;
  }
}

export class LineMidpointTool extends SegmentTool {
  readonly id = "lineMidpoint" as const;
  protected readonly span = 2;

  prompt(): PromptId {
    return this.start ? "lineMidpointEnd" : "lineMidpointStart";
  }

  /** From the mirror image of the pointer through the middle to the pointer. */
  protected segment(start: P, to: P): readonly [P, P] {
    return [[2 * start[0] - to[0], 2 * start[1] - to[1]], to];
  }

  protected async send(start: Anchor, end: SegmentEnd): Promise<boolean> {
    const angle = this.angleOf(end);
    const outcome = await this.ctx.run({ kind: "lineMidpoint" }, () =>
      this.ctx.editor.addShape("line-midpoint", { mid: start.input, end: end.anchor.input, ...(end.length ? { length: end.length } : {}), ...(angle ? { angle } : {}) }),
    );
    return outcome.ok;
  }
}

const lineMidpoint: DrawToolModule<"lineMidpoint"> = {
  id: "lineMidpoint",
  glyph: "toolLineMidpoint",
  draws: true,
  order: 12,
  repeatable: true,
  toolbar: { group: "create", family: "line" },
  create: (ctx) => new LineMidpointTool(ctx),
};

export default lineMidpoint;
