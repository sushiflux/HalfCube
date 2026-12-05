// The polygon whose corners lie on the helper circle (the radius line runs to a corner): the centre, then the circle and the turn.
import { PolygonCircleTool } from "../polygon-tools.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    polygonInner: true;
  }
  interface DrawPromptIds {
    polygonInnerCentre: true;
    polygonInnerSize: true;
  }
}

export class PolygonInnerTool extends PolygonCircleTool {
  readonly id = "polygonInner" as const;
  protected readonly inner = true;
  protected readonly prompts: readonly [PromptId, PromptId] = ["polygonInnerCentre", "polygonInnerSize"];
}

const polygonInner: DrawToolModule<"polygonInner"> = {
  id: "polygonInner",
  glyph: "toolPolygonInner",
  draws: true,
  order: 51,
  repeatable: true,
  toolbar: { group: "create", family: "polygon" },
  create: (ctx) => new PolygonInnerTool(ctx),
};

export default polygonInner;
