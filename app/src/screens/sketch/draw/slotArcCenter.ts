// The arc slot around a centre: the centre, the centre of the first end arc (which sets the radius), the centre of the second (swept round the
// centre, either way), then the width.
import { ArcSlotCenterBase } from "../slot-tools.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    slotArcCenter: true;
  }
  interface DrawPromptIds {
    slotArcCenterCentre: true;
    slotArcCenterStart: true;
    slotArcCenterEnd: true;
    slotArcCenterWidth: true;
  }
}

export class SlotArcCenterTool extends ArcSlotCenterBase {
  readonly id = "slotArcCenter" as const;
  protected readonly prompts: readonly [PromptId, PromptId, PromptId, PromptId] = ["slotArcCenterCentre", "slotArcCenterStart", "slotArcCenterEnd", "slotArcCenterWidth"];
}

const slotArcCenter: DrawToolModule<"slotArcCenter"> = {
  id: "slotArcCenter",
  glyph: "toolSlotArcCenter",
  draws: true,
  order: 64,
  repeatable: true,
  toolbar: { group: "create", family: "slot" },
  create: (ctx) => new SlotArcCenterTool(ctx),
};

export default slotArcCenter;
