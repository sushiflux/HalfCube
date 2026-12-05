// The constraint tool "coincident" as a module of the registry. Deckungsgleich: two points, or a point and a curve. The picking rules and the engine call are
// the constraint tool (constraint-tool.ts); this file only says where the tool stands in the toolbar.
import { ConstraintTool } from "../constraint-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    coincident: true;
  }
}

const coincident: DrawToolModule<"coincident"> = {
  id: "coincident",
  glyph: "cCoincident",
  // A constraint tool picks with the normal pointer and draws nothing. Its order numbers come after every drawing and modifying tool,
  // so the registry (and the order of the repeat key) lists the constraints last; inside the group they rank by this number.
  draws: false,
  order: 1010,
  repeatable: true,
  toolbar: { group: "constraints", button: true },
  create: (ctx) => new ConstraintTool(ctx, "coincident"),
};

export default coincident;
