// The chamfer tool "chamferEqual": equal legs: one length from the corner, the same on both lines (the second dimension is a formula on the first). Choosing, the fields, the refusals and the keys are those of every corner tool (corner-tool.ts, chamfer-tool.ts); the
// maths is model/fillet-math.ts, the edit the modification model/sketch-modify/chamfer.ts.
import { ChamferTool } from "../chamfer-tool.ts";
import type { DrawToolModule, EditAction, PromptId, ToolContext } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    chamferEqual: true;
  }
  interface DrawPromptIds {
    chamferEqualPick: true;
    chamferEqualSecond: true;
    chamferEqualValues: true;
  }
}

export class ChamferEqualTool extends ChamferTool {
  readonly id = "chamferEqual" as const;
  protected readonly mode = "equal" as const;
  protected readonly action: EditAction = { kind: "chamferEqual" };
  protected readonly prompts: { pick: PromptId; second: PromptId; values: PromptId } = { pick: "chamferEqualPick", second: "chamferEqualSecond", values: "chamferEqualValues" };

  constructor(ctx: ToolContext) {
    super(ctx, ["chamferDistance"]);
  }
}

const chamferEqual: DrawToolModule<"chamferEqual"> = {
  id: "chamferEqual",
  glyph: "toolSketchChamfer",
  draws: false,
  order: 201,
  repeatable: true,
  toolbar: { group: "modify", family: "corner" },
  create: (ctx) => new ChamferEqualTool(ctx),
};

export default chamferEqual;
