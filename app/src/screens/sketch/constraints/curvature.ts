// The constraint tool "curvature" as a module of the registry. Krümmung: two curves that meet at an end point run on with the same tangent and the same curvature (G2); it replaces a tangent on the same pair.
// The picking rules and the engine call are the constraint tool (constraint-tool.ts); this file only says where the tool stands in the toolbar.
import { ConstraintTool } from "../constraint-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    curvature: true;
  }
}

const curvature: DrawToolModule<"curvature"> = {
  id: "curvature",
  glyph: "cCurvature",
  // A constraint tool picks with the normal pointer and draws nothing. Its order numbers come after every drawing and modifying tool,
  // so the registry (and the order of the repeat key) lists the constraints last; inside the group they rank by this number.
  draws: false,
  order: 1140,
  repeatable: true,
  toolbar: { group: "constraints", family: "relation" },
  create: (ctx) => new ConstraintTool(ctx, "curvature"),
};

export default curvature;
