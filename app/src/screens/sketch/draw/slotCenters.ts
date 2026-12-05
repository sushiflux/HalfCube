// The slot between the centres of its two end arcs: the first centre, the second, then the width.
import type { Pt } from "../../../model/arc-math.ts";
import type { PointInput } from "../../../model/index.ts";
import { StraightSlotTool } from "../slot-tools.ts";
import type { Anchor } from "../snap.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    slotCenters: true;
  }
  interface DrawPromptIds {
    slotCentersFirst: true;
    slotCentersSecond: true;
    slotCentersWidth: true;
  }
}

export class SlotCentersTool extends StraightSlotTool {
  readonly id = "slotCenters" as const;
  protected readonly prompts: readonly [PromptId, PromptId, PromptId] = ["slotCentersFirst", "slotCentersSecond", "slotCentersWidth"];

  protected caps(a: Pt, b: Pt): [Pt, Pt] {
    return [a, b];
  }

  // The clicks are the cap centres: an existing point there stays that point.
  protected override capInputs(a: Anchor, b: Anchor): [PointInput, PointInput] {
    return [a.input, b.input];
  }
}

const slotCenters: DrawToolModule<"slotCenters"> = {
  id: "slotCenters",
  glyph: "toolSlotCenters",
  draws: true,
  order: 60,
  repeatable: true,
  toolbar: { group: "create", family: "slot" },
  create: (ctx) => new SlotCentersTool(ctx),
};

export default slotCenters;
