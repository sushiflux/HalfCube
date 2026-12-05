// The constraint tool "symmetric" as a module of the registry. Symmetrie: two points or two curves of one kind are mirror images about a line (or, for points, about a point); the mirror is picked last.
// The picking rules and the engine call are the constraint tool (constraint-tool.ts); this file only says where the tool stands in the toolbar.
import { ConstraintTool } from "../constraint-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    symmetric: true;
  }
}

const symmetric: DrawToolModule<"symmetric"> = {
  id: "symmetric",
  glyph: "cSymmetric",
  // A constraint tool picks with the normal pointer and draws nothing. Its order numbers come after every drawing and modifying tool,
  // so the registry (and the order of the repeat key) lists the constraints last; inside the group they rank by this number.
  draws: false,
  order: 1130,
  repeatable: true,
  toolbar: { group: "constraints", family: "relation" },
  create: (ctx) => new ConstraintTool(ctx, "symmetric"),
};

export default symmetric;
