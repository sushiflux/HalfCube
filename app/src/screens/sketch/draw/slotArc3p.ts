// The arc slot through three points: the centres of the two end arcs, a third point on the arc between them, then the width.
import { ArcSlot3PBase } from "../slot-tools.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    slotArc3p: true;
  }
  interface DrawPromptIds {
    slotArc3pStart: true;
    slotArc3pEnd: true;
    slotArc3pThrough: true;
    slotArc3pWidth: true;
  }
}

export class SlotArc3PTool extends ArcSlot3PBase {
  readonly id = "slotArc3p" as const;
  protected readonly prompts: readonly [PromptId, PromptId, PromptId, PromptId] = ["slotArc3pStart", "slotArc3pEnd", "slotArc3pThrough", "slotArc3pWidth"];
}

const slotArc3p: DrawToolModule<"slotArc3p"> = {
  id: "slotArc3p",
  glyph: "toolSlotArc3P",
  draws: true,
  order: 63,
  repeatable: true,
  toolbar: { group: "create", family: "slot" },
  create: (ctx) => new SlotArc3PTool(ctx),
};

export default slotArc3p;
