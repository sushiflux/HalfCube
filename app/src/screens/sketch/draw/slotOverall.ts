// The slot given by its overall length: the two outermost points, then the width. The end arcs' centres lie half a width inside them.
import type { Pt } from "../../../model/arc-math.ts";
import { distance } from "../geometry.ts";
import { StraightSlotTool } from "../slot-tools.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    slotOverall: true;
  }
  interface DrawPromptIds {
    slotOverallFirst: true;
    slotOverallSecond: true;
    slotOverallWidth: true;
  }
}

export class SlotOverallTool extends StraightSlotTool {
  readonly id = "slotOverall" as const;
  protected readonly prompts: readonly [PromptId, PromptId, PromptId] = ["slotOverallFirst", "slotOverallSecond", "slotOverallWidth"];

  protected caps(a: Pt, b: Pt, r: number): [Pt, Pt] | null {
    const length = distance(a, b);
    // The two end arcs need the whole width between the ends; at exactly the width they would be one circle.
    if (!(length > 2 * r)) return null;
    const d: Pt = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    return [
      [a[0] + d[0] * r, a[1] + d[1] * r],
      [b[0] - d[0] * r, b[1] - d[1] * r],
    ];
  }
}

const slotOverall: DrawToolModule<"slotOverall"> = {
  id: "slotOverall",
  glyph: "toolSlotOverall",
  draws: true,
  order: 61,
  repeatable: true,
  toolbar: { group: "create", family: "slot" },
  create: (ctx) => new SlotOverallTool(ctx),
};

export default slotOverall;
