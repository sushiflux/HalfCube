// The chamfer tool "chamferTwoDist": two lengths from the corner, the first on the line clicked first (Tab changes the field). Choosing, the fields, the refusals and the keys are those of every corner tool (corner-tool.ts, chamfer-tool.ts); the
// maths is model/fillet-math.ts, the edit the modification model/sketch-modify/chamfer.ts.
import { ChamferTool } from "../chamfer-tool.ts";
import type { DrawToolModule, EditAction, PromptId, ToolContext } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    chamferTwoDist: true;
  }
  interface DrawPromptIds {
    chamferTwoDistPick: true;
    chamferTwoDistSecond: true;
    chamferTwoDistValues: true;
  }
}

export class ChamferTwoDistTool extends ChamferTool {
  readonly id = "chamferTwoDist" as const;
  protected readonly mode = "twoDist" as const;
  protected readonly action: EditAction = { kind: "chamferTwoDist" };
  protected readonly prompts: { pick: PromptId; second: PromptId; values: PromptId } = { pick: "chamferTwoDistPick", second: "chamferTwoDistSecond", values: "chamferTwoDistValues" };

  constructor(ctx: ToolContext) {
    super(ctx, ["chamferDistance", "chamferDistance2"]);
  }
}

const chamferTwoDist: DrawToolModule<"chamferTwoDist"> = {
  id: "chamferTwoDist",
  glyph: "toolSketchChamfer2D",
  draws: false,
  order: 203,
  repeatable: true,
  toolbar: { group: "modify", family: "corner" },
  create: (ctx) => new ChamferTwoDistTool(ctx),
};

export default chamferTwoDist;
