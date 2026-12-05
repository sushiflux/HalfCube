// "Schnittmenge": the curves where faces or bodies cut the sketch plane, the points where edges cross it (projection-tool.ts).
import type { DrawToolModule } from "../../tool.ts";
import { ProjectionPickTool } from "../projection-tool.ts";

const intersect: DrawToolModule<"intersect"> = {
  id: "intersect",
  glyph: "fnIntersect",
  draws: false,
  order: 95,
  repeatable: true,
  toolbar: { group: "create", family: "project" },
  create: (ctx) => new ProjectionPickTool(ctx, "intersect"),
};

export default intersect;
