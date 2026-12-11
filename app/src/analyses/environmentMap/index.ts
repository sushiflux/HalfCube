// The analysis kind "environmentMap": the faces mirror a surrounding, so dents and breaks show in the reflection. The picture follows the mirrored viewing
// direction alone.
import { oneOf, optional } from "../../commands/params.ts";
import { accuracyParam, showEdgesParam } from "../common/params.ts";
import { facePick } from "../common/picks.ts";
import { activeComponent } from "../common/start.ts";
import { buildSurfaces, surfaceWants } from "../common/surfaces.ts";
import { defineAnalysis } from "../descriptor.ts";

export default defineAnalysis<"environmentMap">({
  kind: "environmentMap",
  glyph: "fnEnvMap",
  settings: {
    environment: optional(oneOf(["room"] as const)),
    accuracy: accuracyParam,
    showEdges: showEdgesParam,
  },
  startTarget: activeComponent,
  picks: { faces: facePick() },
  needsFaces: true,
  plan: surfaceWants,
  build: (ctx, entry) => buildSurfaces(ctx, entry, { paint: (parts) => ({ looks: parts.map(() => ({ kind: "environment", environment: entry.environment })) }) }),
});
