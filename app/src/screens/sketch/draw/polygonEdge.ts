// The polygon built on one edge: its two corners are clicked, the polygon lies on the left of the direction from the first to the second.
import { PolygonEdgeTool } from "../polygon-tools.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    polygonEdge: true;
  }
  interface DrawPromptIds {
    polygonEdgeStart: true;
    polygonEdgeEnd: true;
  }
}

const polygonEdge: DrawToolModule<"polygonEdge"> = {
  id: "polygonEdge",
  glyph: "toolPolygonEdge",
  draws: true,
  order: 52,
  repeatable: true,
  toolbar: { group: "create", family: "polygon" },
  create: (ctx) => new PolygonEdgeTool(ctx),
};

export default polygonEdge;
