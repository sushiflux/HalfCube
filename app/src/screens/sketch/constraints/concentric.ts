// The constraint tool "concentric" as a module of the registry. Konzentrisch: two of circle, arc, ellipse and elliptical arc share one centre.
// The picking rules and the engine call are the constraint tool (constraint-tool.ts); this file only says where the tool stands in the toolbar.
import { ConstraintTool } from "../constraint-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    concentric: true;
  }
}

const concentric: DrawToolModule<"concentric"> = {
  id: "concentric",
  glyph: "cConcentric",
  // A constraint tool picks with the normal pointer and draws nothing. Its order numbers come after every drawing and modifying tool,
  // so the registry (and the order of the repeat key) lists the constraints last; inside the group they rank by this number.
  draws: false,
  order: 1110,
  repeatable: true,
  toolbar: { group: "constraints", family: "relation" },
  create: (ctx) => new ConstraintTool(ctx, "concentric"),
};

export default concentric;
