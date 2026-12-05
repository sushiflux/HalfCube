// The constraint tool "tangent" as a module of the registry. Tangential: two curves touch (a line and a round curve anywhere, curves with ends at an end point they share).
// The picking rules and the engine call are the constraint tool (constraint-tool.ts); this file only says where the tool stands in the toolbar.
import { ConstraintTool } from "../constraint-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    tangent: true;
  }
}

const tangent: DrawToolModule<"tangent"> = {
  id: "tangent",
  glyph: "cTangent",
  // A constraint tool picks with the normal pointer and draws nothing. Its order numbers come after every drawing and modifying tool,
  // so the registry (and the order of the repeat key) lists the constraints last; inside the group they rank by this number.
  draws: false,
  order: 1045,
  repeatable: true,
  toolbar: { group: "constraints", button: true },
  create: (ctx) => new ConstraintTool(ctx, "tangent"),
};

export default tangent;
