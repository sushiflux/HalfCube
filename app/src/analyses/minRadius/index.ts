// The analysis kind "minRadius": the faces coloured where they bend more tightly than a limit, and the smallest radius as a number with its place. The colours come
// from the curvatures of the analysis mesh, the number and the place from the engine's own reading of the surfaces (inspect.minRadius), which is exact between
// the points of the mesh. A ring in the view marks the place.
import { number, oneOf, optional } from "../../commands/params.ts";
import { MAX_MODEL_EXTENT_MM } from "../../document/model-limits.ts";
import { accuracyParam, showEdgesParam } from "../common/params.ts";
import { facePick } from "../common/picks.ts";
import { activeComponent } from "../common/start.ts";
import { buildSurfaces, surfaceAsks, surfaceWants, type Painted, type SurfacePart } from "../common/surfaces.ts";
import type { BuildContext, EntryContent } from "../content.ts";
import { defineAnalysis } from "../descriptor.ts";
import type { AnalysisOf } from "../types.ts";
import { radiusWant, type RadiusAnswer } from "./request.ts";
import { factsOf, radiusFacts, radiusRange, radiusValues, RADIUS_SCALE, smallestSpot } from "./scale.ts";

type Entry = AnalysisOf<"minRadius">;

/** The colours of every body of the entry (the radius of each point up to the limit) and what the engine says of the smallest radius. */
function paint(entry: Entry, parts: readonly SurfacePart<RadiusAnswer>[]): Painted {
  const range = radiusRange(entry.limit);
  const looks = parts.map(({ answer }) => ({ kind: "scalar" as const, values: radiusValues(answer.k1, answer.k2, entry.limit, entry.side), range, scale: RADIUS_SCALE }));
  return { looks, range, facts: radiusFacts(parts.map(({ extra }) => ({ body: extra.body, faces: extra.faces }))) };
}

function build(ctx: BuildContext, entry: Entry): EntryContent {
  const built = buildSurfaces<RadiusAnswer>(ctx, entry, { paint: (parts) => paint(entry, parts), extra: radiusWant });
  const facts = factsOf(built.status.facts);
  const smallest = facts ? smallestSpot(facts, entry.side) : null;
  if (!smallest) return built;
  const { point } = smallest.spot;
  const bodyId = smallest.spot.body;
  // The ring round the smallest radius. The same object while the place stays.
  const guides = ctx.memo("ring", [entry.id, bodyId, point.x, point.y, point.z], () => [{ key: `${entry.id}:smallest`, look: "ring" as const, point, bodyId }]);
  return { ...built, guides };
}

export default defineAnalysis<"minRadius">({
  kind: "minRadius",
  glyph: "fnMinRadius",
  settings: {
    limit: optional(number({ min: 0.001, max: MAX_MODEL_EXTENT_MM, description: "Minimum radius: radii below this value (mm) are marked." })),
    side: optional(oneOf(["both", "convex", "concave"] as const)),
    accuracy: accuracyParam,
    showEdges: showEdgesParam,
  },
  startTarget: activeComponent,
  picks: { faces: facePick() },
  needsFaces: true,
  plan: (ctx, entry) => [...surfaceWants(ctx, entry), ...surfaceAsks(ctx, entry).map(radiusWant)],
  build,
});
