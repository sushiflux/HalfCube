// The analysis kind "zebra": stripes of a mirrored environment on the faces, which show how smoothly faces run into each other.
import { number, oneOf, optional } from "../../commands/params.ts";
import { accuracyParam, showEdgesParam } from "../common/params.ts";
import { facePick } from "../common/picks.ts";
import { activeComponent } from "../common/start.ts";
import { buildSurfaces, surfaceWants } from "../common/surfaces.ts";
import { defineAnalysis } from "../descriptor.ts";

export default defineAnalysis<"zebra">({
  kind: "zebra",
  glyph: "fnZebra",
  settings: {
    direction: optional(oneOf(["horizontal", "vertical", "diagonal"] as const)),
    spacing: optional(number({ min: 6, max: 28, description: "Zebra: distance between two stripes in degrees." })),
    fixedTo: optional(oneOf(["environment", "view"] as const)),
    accuracy: accuracyParam,
    showEdges: showEdgesParam,
  },
  startTarget: activeComponent,
  picks: { faces: facePick() },
  needsFaces: true,
  plan: surfaceWants,
  build: (ctx, entry) =>
    buildSurfaces(ctx, entry, {
      paint: (parts) => ({ looks: parts.map(() => ({ kind: "zebra", direction: entry.direction, spacingDeg: entry.spacing, fixedTo: entry.fixedTo })) }),
    }),
});
