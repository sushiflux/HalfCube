// The slot given by its middle and one outermost point: the middle, the end, then the width. The other end mirrors the first through the
// middle. A middle that is an existing point (or the origin, or a point on a curve) is tied to the middle of the slot's centre line.
import type { Pt } from "../../../model/arc-math.ts";
import type { PointInput } from "../../../model/index.ts";
import { distance } from "../geometry.ts";
import { StraightSlotTool } from "../slot-tools.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    slotCenterPoint: true;
  }
  interface DrawPromptIds {
    slotCenterPointMiddle: true;
    slotCenterPointEnd: true;
    slotCenterPointWidth: true;
  }
}

export class SlotCenterPointTool extends StraightSlotTool {
  readonly id = "slotCenterPoint" as const;
  protected readonly prompts: readonly [PromptId, PromptId, PromptId] = ["slotCenterPointMiddle", "slotCenterPointEnd", "slotCenterPointWidth"];

  protected caps(a: Pt, b: Pt, r: number): [Pt, Pt] | null {
    const reach = distance(a, b);
    // The slot runs from the mirrored end to this one: its length is twice the distance and must be more than the width.
    if (!(reach > r)) return null;
    const d: Pt = [(b[0] - a[0]) / reach, (b[1] - a[1]) / reach];
    const far: Pt = [a[0] - d[0] * reach, a[1] - d[1] * reach];
    return [
      [far[0] + d[0] * r, far[1] + d[1] * r],
      [b[0] - d[0] * r, b[1] - d[1] * r],
    ];
  }

  protected override middle(): PointInput | undefined {
    const a = this.anchors[0];
    return a && (a.kind === "point" || a.kind === "origin" || a.kind === "curve") ? a.input : undefined;
  }
}

const slotCenterPoint: DrawToolModule<"slotCenterPoint"> = {
  id: "slotCenterPoint",
  glyph: "toolSlotCenterPoint",
  draws: true,
  order: 62,
  repeatable: true,
  toolbar: { group: "create", family: "slot" },
  create: (ctx) => new SlotCenterPointTool(ctx),
};

export default slotCenterPoint;
