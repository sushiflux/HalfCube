// The constraint tool "collinear" as a module of the registry. Kollinear: two lines lie on one straight line.
// The picking rules and the engine call are the constraint tool (constraint-tool.ts); this file only says where the tool stands in the toolbar.
import { ConstraintTool } from "../constraint-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    collinear: true;
  }
}

const collinear: DrawToolModule<"collinear"> = {
  id: "collinear",
  glyph: "cCollinear",
  // A constraint tool picks with the normal pointer and draws nothing. Its order numbers come after every drawing and modifying tool,
  // so the registry (and the order of the repeat key) lists the constraints last; inside the group they rank by this number.
  draws: false,
  order: 1120,
  repeatable: true,
  toolbar: { group: "constraints", family: "relation" },
  create: (ctx) => new ConstraintTool(ctx, "collinear"),
};

export default collinear;
