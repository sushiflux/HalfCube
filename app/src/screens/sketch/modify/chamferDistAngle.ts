// The chamfer tool "chamferDistAngle": a length on the first line and the angle at its end between the leg towards the corner and the chamfer (Tab changes the field). Choosing, the fields, the refusals and the keys are those of every corner tool (corner-tool.ts, chamfer-tool.ts); the
// maths is model/fillet-math.ts, the edit the modification model/sketch-modify/chamfer.ts.
import { ChamferTool } from "../chamfer-tool.ts";
import type { DrawToolModule, EditAction, PromptId, ToolContext } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    chamferDistAngle: true;
  }
  interface DrawPromptIds {
    chamferDistAnglePick: true;
    chamferDistAngleSecond: true;
    chamferDistAngleValues: true;
  }
}

export class ChamferDistAngleTool extends ChamferTool {
  readonly id = "chamferDistAngle" as const;
  protected readonly mode = "distAngle" as const;
  protected readonly action: EditAction = { kind: "chamferDistAngle" };
  protected readonly prompts: { pick: PromptId; second: PromptId; values: PromptId } = { pick: "chamferDistAnglePick", second: "chamferDistAngleSecond", values: "chamferDistAngleValues" };

  constructor(ctx: ToolContext) {
    super(ctx, ["chamferDistance", "chamferAngle"]);
  }
}

const chamferDistAngle: DrawToolModule<"chamferDistAngle"> = {
  id: "chamferDistAngle",
  glyph: "toolSketchChamferDA",
  draws: false,
  order: 202,
  repeatable: true,
  toolbar: { group: "modify", family: "corner" },
  create: (ctx) => new ChamferDistAngleTool(ctx),
};

export default chamferDistAngle;
