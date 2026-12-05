// The centre line tool: a straight segment that is drawn dash-dot and belongs to no profile. Two points; the length and the angle can be typed.
import type { P } from "../geometry.ts";
import type { Anchor } from "../snap.ts";
import { SegmentTool, type SegmentEnd } from "../segment-tool.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    centerline: true;
  }
  interface DrawPromptIds {
    centerlineStart: true;
    centerlineEnd: true;
  }
}

export class CenterlineTool extends SegmentTool {
  readonly id = "centerline" as const;
  protected readonly span = 1;
  protected override readonly centerline = true;

  prompt(): PromptId {
    return this.start ? "centerlineEnd" : "centerlineStart";
  }

  protected segment(start: P, to: P): readonly [P, P] {
    return [start, to];
  }

  protected async send(start: Anchor, end: SegmentEnd): Promise<boolean> {
    const angle = this.angleOf(end);
    const outcome = await this.ctx.run({ kind: "centerline" }, () =>
      this.ctx.editor.addShape("centerline", { a: start.input, b: end.anchor.input, ...(end.length ? { length: end.length } : {}), ...(angle ? { angle } : {}) }),
    );
    return outcome.ok;
  }
}

const centerline: DrawToolModule<"centerline"> = {
  id: "centerline",
  glyph: "toolCenterline",
  draws: true,
  order: 11,
  repeatable: true,
  toolbar: { group: "create", family: "line" },
  create: (ctx) => new CenterlineTool(ctx),
};

export default centerline;
