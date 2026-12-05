// The constraint tool "midpoint" as a module of the registry. Mittelpunkt: a point is the middle of a line or of an arc.
// The picking rules and the engine call are the constraint tool (constraint-tool.ts); this file only says where the tool stands in the toolbar.
import { ConstraintTool } from "../constraint-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    midpoint: true;
  }
}

const midpoint: DrawToolModule<"midpoint"> = {
  id: "midpoint",
  glyph: "cMidpoint",
  // A constraint tool picks with the normal pointer and draws nothing. Its order numbers come after every drawing and modifying tool,
  // so the registry (and the order of the repeat key) lists the constraints last; inside the group they rank by this number.
  draws: false,
  order: 1100,
  repeatable: true,
  toolbar: { group: "constraints", family: "point" },
  create: (ctx) => new ConstraintTool(ctx, "midpoint"),
};

export default midpoint;
