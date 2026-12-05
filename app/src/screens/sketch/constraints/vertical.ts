// The constraint tool "vertical" as a module of the registry. Vertical: a line, or two points. The picking rules and the engine call are
// the constraint tool (constraint-tool.ts); this file only says where the tool stands in the toolbar.
import { ConstraintTool } from "../constraint-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    vertical: true;
  }
}

const vertical: DrawToolModule<"vertical"> = {
  id: "vertical",
  glyph: "cVertical",
  // A constraint tool picks with the normal pointer and draws nothing. Its order numbers come after every drawing and modifying tool,
  // so the registry (and the order of the repeat key) lists the constraints last; inside the group they rank by this number.
  draws: false,
  order: 1030,
  repeatable: true,
  toolbar: { group: "constraints", button: true },
  create: (ctx) => new ConstraintTool(ctx, "vertical"),
};

export default vertical;
