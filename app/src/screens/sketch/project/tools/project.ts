// "Projizieren": body edges exactly, faces as their edges, whole bodies as their outline (projection-tool.ts).
import type { DrawToolModule } from "../../tool.ts";
import { ProjectionPickTool } from "../projection-tool.ts";

const project: DrawToolModule<"project"> = {
  id: "project",
  glyph: "fnProject",
  draws: false,
  order: 94,
  repeatable: true,
  toolbar: { group: "create", family: "project" },
  create: (ctx) => new ProjectionPickTool(ctx, "project"),
};

export default project;
