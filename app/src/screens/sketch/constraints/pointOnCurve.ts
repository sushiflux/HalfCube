// The constraint tool "pointOnCurve" as a module of the registry. Punkt auf Kurve: a point on a line or a circle. The picking rules and the engine call are
// the constraint tool (constraint-tool.ts); this file only says where the tool stands in the toolbar.
import { ConstraintTool } from "../constraint-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    pointOnCurve: true;
  }
}

const pointOnCurve: DrawToolModule<"pointOnCurve"> = {
  id: "pointOnCurve",
  glyph: "cOnCurve",
  // A constraint tool picks with the normal pointer and draws nothing. Its order numbers come after every drawing and modifying tool,
  // so the registry (and the order of the repeat key) lists the constraints last; inside the group they rank by this number.
  draws: false,
  order: 1080,
  repeatable: true,
  toolbar: { group: "constraints", family: "point" },
  create: (ctx) => new ConstraintTool(ctx, "pointOnCurve"),
};

export default pointOnCurve;
