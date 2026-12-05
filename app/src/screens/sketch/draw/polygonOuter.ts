// The polygon whose sides touch the helper circle (the radius line runs to the middle of a side): the centre, then the circle and the turn.
import { PolygonCircleTool } from "../polygon-tools.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    polygonOuter: true;
  }
  interface DrawPromptIds {
    polygonOuterCentre: true;
    polygonOuterSize: true;
  }
}

export class PolygonOuterTool extends PolygonCircleTool {
  readonly id = "polygonOuter" as const;
  protected readonly inner = false;
  protected readonly prompts: readonly [PromptId, PromptId] = ["polygonOuterCentre", "polygonOuterSize"];
}

const polygonOuter: DrawToolModule<"polygonOuter"> = {
  id: "polygonOuter",
  glyph: "toolPolygonOuter",
  draws: true,
  order: 50,
  repeatable: true,
  toolbar: { group: "create", family: "polygon" },
  create: (ctx) => new PolygonOuterTool(ctx),
};

export default polygonOuter;
